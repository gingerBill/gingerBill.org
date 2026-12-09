---
{
	"title": "Virtual Memory",
	"slug": "memory-allocation-strategies-007",
	"author": "Ginger Bill",
	"date": "2026-12-09",
	"series": [
		"Memory Allocation Strategies"
	],
	"categories": [
		"memory allocation theory"
	],
	"tags": [
		"memory allocation theory odin c"
	],
	"contents": true,
	"draft": true
}
---

<!-- MOCK-UP: the text is a first pass to see how the diagrams sit with prose. Every fact is from virtual-memory-facts.md, where each one is sourced. -->

**TL;DR:** Page tables are a nested hash map from virtual pages to physical frames, which the hardware looks up for you and caches in the TLB. The operating system decides what goes in the map, and that decision (commit or overcommit) is what really differs between Windows, Linux, and macOS.

---

In the previous article, we looked at the [buddy allocator](/article/2021/12/02/memory-allocation-strategies-006/), and at the end of it I did say that the next set of articles would discuss virtual memory, covering how it works, how you can utilize it, and its general benefits. Well, I am only five years late, which I guess is better late than never.

In the [first article](/article/2019/02/01/memory-allocation-strategies-001/) of the series, I explained that the model of memory which splits things into "the stack" and "the heap" is not a good way of thinking about things any more, and that the better way to think about it is as a unified linear address space that you can split however you like. This is all because modern machines now utilize something called virtual memory. In this article, I will explain how that address space actually works, how the hardware translates addresses, how the operating system builds on top of it, and how your operating system of choice exposes it. In the next article, I will use all of this to show you how to build allocators based on virtual memory directly.

Note that throughout this article, I will be talking about 64-bit systems, specifically AMD64 (x86-64) and ARM64 (AArch64). The same principles do apply to 32-bit systems too. It is just the specifics that will differ. But if you understand these principles, learning the specifics will be a lot easier.

# The Point of Virtual Memory

Every process is given its own *virtual* address space by the operating system. These addresses are not the hardware addresses directly. Rather, the hardware maps each of these *virtual* addresses onto a *physical* address on every single access. Two processes can have exactly the same virtual address, but it will map to completely different physical memory.

![Two virtual address spaces mapped onto one physical memory](/images/memory-allocation-strategies/vm01_address_spaces.svg#center)

The main point of virtual memory is that it offers some very nice things.

* **Isolation.** A process cannot touch memory it has no mapping for, including the memory of other processes.
* **A large, linear address space.** Each process gets 128 TiB or more, regardless of how much RAM there is, meaning you can utilize any address for your specific needs.
* **Indirection.** Because every access goes through a look-up table, the operating system can change what is behind an address without the program needing to know. This lovely property allows for numerous things such as lazy allocation, shared memory, copy-on-write, and paging to disk (not just RAM, which I did explain in the first article).

Memory is translated in fixed-size chunks, where something called a *page* of virtual memory is mapped onto a *frame* of physical memory. These address mappings are stored in *page tables*, which are then read by the CPU's *memory management unit*, and the most recently used translations are cached in the *translation lookaside buffer* (TLB). If a translation for an address is missing or the access is not allowed, the CPU will raise a *page fault*, and then the operating system decides what happens.[^manuals]

[^manuals]: The hardware half of this article comes from three manuals. The first is the [Intel SDM](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html), where chapter 4 of [volume 3A](https://cdrdv2.intel.com/v1/dl/getContent/671190) covers canonical addresses and chapter 5 covers paging (Intel renumbered the chapters in 2026). The second is chapter 5 of volume 2 of [AMD's APM](https://www.scs.stanford.edu/~zyedidia/docs/x86/amd-manual.pdf), which is a mirror of revision 3.38 because AMD's own link is currently broken. The third is the [Arm ARM](https://developer.arm.com/documentation/ddi0487/latest/) (DDI 0487, chapter D8) with [Arm's register descriptions](https://developer.arm.com/documentation/ddi0601) for the bit positions.

# Translation by Pages

This might sound odd, but only the page number of an address is translated, while the offset within the page passes straight through. With 4 KiB pages, the bottom 12 bits are the offset.[^page-size]

[^page-size]: On AMD64, 4 KiB is the only base page size the hardware has, so the operating system cannot change it. A program can still ask for larger pages for a particular allocation, with [huge pages](https://docs.kernel.org/admin-guide/mm/hugetlbpage.html) or [transparent huge pages](https://docs.kernel.org/admin-guide/mm/transhuge.html) on Linux and [large pages](https://learn.microsoft.com/en-us/windows/win32/memory/large-page-support) on Windows. On ARM64, the operating system picks the base page size itself. macOS uses 16 KiB, and on Linux it is a kernel build option, which is why Red Hat ships a [separate 64 KiB kernel](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/managing_monitoring_and_updating_the_kernel/what-is-kernel-64k_managing-monitoring-and-updating-the-kernel).

So translation is a look-up that, given a virtual page number, finds the frame. A good way to think about the structure that does this is as a *hash map* from virtual page numbers to frames.

Now a single flat map would be daft, since one entry for every possible page in a 48-bit address space would require 2<sup>36</sup> entries of 8 bytes each, meaning each process would need 512 GiB of map just to describe its memory. So instead of a single map, it is a hash map *of* hash maps *of* hash maps *of* hash maps, nested four levels deep. The page number is split into four 9-bit pieces, and each piece is the key at one level.

![Splitting a 48-bit virtual address into page-table indices](/images/memory-allocation-strategies/vm02_va_split-static.svg#center)

Conceptually, you can think of translation as four nested look-ups.

```c
frame = page_tables[pml4_index][pdpt_index][pd_index][pt_index];
physical_address = frame + offset;
```

However, the analogy is just that, an analogy, and each of those maps is an odd kind of hash map.

* **The hash is "free".** Each key is just 9 bits of the address, used directly as an index into an array of 512 entries, meaning there are no collisions nor resizing.
* **Each map is one page.** 512 entries × 8 bytes = 4 KiB.
* **Each value is the next map or the answer.** Every level points to the next map and the last level gives the frame.
* **Maps only exist where they are needed.** Unused parts of the address space have no inner maps at all, which is why a process using a few megabytes needs only a handful of pages of page table.
* **A missing key is a page fault.** The look-up fails, and the CPU asks the operating system what to do.

![Page tables as nested maps and the TLB as a cache of the flattened look-up](/images/memory-allocation-strategies/vm02b_nested_maps.svg#center)

There will be some computer scientists who will tell me that this is actually a [radix tree](https://wikipedia.org/wiki/Radix_tree)[^radix], and they would be right. But I think the conceptualization as a nested hash map whose hash is just "some of the bits" is the more useful way to think about it, because it makes everything else obvious. For example, the TLB is a cache of the look-up, a huge page is a value stored at an outer level, and two processes sharing memory are two maps holding the same value. All of these are akin to a map look-up.

[^radix]: A trie keyed by 9-bit digits, if you would like to be precise at parties.

Unfortunately, the hash map analogy breaks down in two places. First, a real hash map scatters neighbouring keys across its buckets, whereas here neighbouring pages share the same inner maps (512 consecutive pages all live in one map 4). This locality is why walks are cheaper in practice than four random reads and why a huge page can replace a whole inner map. Second, the values are not only pointers, as every entry, at every level, also carries permission bits, and a page is only writable if every map on the way to it says it may be written.

# The TLB

Four nested look-ups, each a read from memory, for every single memory access would be ruinous. So the CPU does what anyone would do with an expensive look-up and caches the answer. The TLB is a small cache of the *flattened* map, from the whole virtual page number straight to the frame, with no levels at all.

```c
// Conceptually, what the TLB caches
frame = tlb[virtual_page_number];
```

![The TLB, where a miss walks the page tables and a hit does not](/images/memory-allocation-strategies/vm09_tlb.svg#center)

A hit costs nothing, whereas a miss means doing every look-up in turn, which is called *walking* the page tables, after which the answer is cached for next time. And like every cache, the hard part is invalidation. The hardware does not keep the TLB coherent with the page tables, so when the operating system changes an entry in the map, it must invalidate the cached copy itself.

## Page Size and the Caches

The TLB has a fixed number of entries, so the amount of memory it covers (its *reach*) is the number of entries times the page size. This is the real reason huge pages matter, as a 2 MiB page covers 512 times as much as a 4 KiB one with the same entry.

The page size also limits the L1 cache. An L1 cache indexed by virtual address and tagged by physical address can only avoid aliasing if its size divided by its associativity is at most the page size.[^vipt] This is why x86 L1 data caches have been 32 KiB 8-way and are now 48 KiB 12-way, as both are exactly 4 KiB per way.[^l1d] The performance cores of Apple's M1 have a 128 KiB L1 data cache, which has been measured at 8-way. That is 16 KiB per way, exactly the size of its pages.[^m1]

[^vipt]: Biswabandan Panda's [lecture on virtually indexed caches](https://www.cse.iitk.ac.in/users/biswap/CS422/L19-VC.pdf) derives this in a few slides.

[^l1d]: The 32 KiB 8-way caches are Skylake's (Intel's [Optimization Reference Manual](https://cdrdv2.intel.com/v1/dl/getContent/671488), Table 2-16) and those of Zen 1 to 4 (AMD's software optimization guides, section 2.6.2). The 48 KiB 12-way caches are Golden Cove's (measured by [Chips and Cheese](https://old.chipsandcheese.com/2022/02/11/going-armchair-quarterback-on-golden-coves-caches/)) and Zen 5's (AMD's [Zen 5 optimization guide](https://docs.amd.com/v/u/en-US/58455_1.00), section 2.6.2).

[^m1]: Apple's public documentation gives none of this. The sizes are from [AnandTech](https://anandtech.com/print/16226/apple-silicon-m1-a14-deep-dive) and the associativity is from Table 1 of [Yu et al.](https://www.usenix.org/system/files/usenixsecurity23-yu-jiyong.pdf) (USENIX Security 2023), who measured it.

# Why AMD64 and ARM64

Everything I've written so far applies to pretty much every modern CPU with virtual memory. Page tables are a these nested maps for pages to frames, and the TLB caches the flattened look-up. And I've covered how a page fault hands over the responsibility to the operating system. RISCV, POWERPC, etc, all do very similar things but are effectively the same.

I am only going to look at AMD64 and ARM64 in detail mostly because these are the two architectures I know best and actually write code for, but they are also what most computers run today. They both share the same core ideas but they do make some different choices. Some of those details are just "trivia" but others really do change how you write code dealing with virtual memory directly, whether you assume a 4 KiB sized page or how expensive changing the mapping on a machine with many cores.

# AMD64

AMD64 has two paging modes which only differ in how many levels of "map" there are. The original *4-level paging* translates 48 bits of address, which is 256 TiB of address space. [*5-level paging*](https://docs.kernel.org/arch/x86/x86_64/5level-paging.html) adds one more map on top and translates 57 bits, which is 128 PiB. It mainly exists because large servers were starting to run out of room with only four levels.[^5level] Each extra level adds 9 bits of address and one more memory read to every walk, meaning 4-level paging is still the common case[^doubt-you-need-that-much] and it is the one used in the examples here.

[^5level]: Linux's [5-level paging notes](https://docs.kernel.org/arch/x86/x86_64/5level-paging.html) give the reasons and the limits. Even with five levels, Linux only hands out user addresses above the 47-bit line to a program that asks for one with an `mmap` hint, because some software, such as JIT compilers, keeps its own data in the top bits of pointers.

[^doubt-you-need-that-much]: I highly doubt you'll be needing more than 256 TiB of virtual memory addresses for anything you are doing.

## Canonical Addresses

A 64-bit pointer does not utilize the entirety of its 64 bits. With 4-level paging, only the bottom 48 bits are translated, and whenever an address is used to access memory, its top 16 bits must be copies of bit 47. This kind of address is called *canonical*. A canonical address is really a *signed* 48-bit number that has been sign-extended to 64 bits. The reasoning behind this allows the address space to be split into two halves with quite a big hole in between.

| Half  | First address           | Last address            | Used for     |
|-------|-------------------------|-------------------------|--------------|
| Lower | `0x0000_0000_0000_0000` | `0x0000_7FFF_FFFF_FFFF` | User space   |
| Upper | `0xFFFF_8000_0000_0000` | `0xFFFF_FFFF_FFFF_FFFF` | Kernel space |

The lower half holds the non-negative values, where bit 47 is 0, and the upper half holds the negative ones, where bit 47 is 1, which is why kernel addresses all start with `0xFFFF`, if you have ever noticed that when stepping through a debugger. Putting user space in the lower half and the kernel in the upper half is only a convention, but all of the major operating systems (Windows, Linux, and macOS) follow the convention.

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm05_x86_canonical-narrow.svg"><img src="/images/memory-allocation-strategies/vm05_x86_canonical.svg" alt="Canonical addresses on AMD64 with 48-bit and 57-bit addresses"></picture><figcaption>The 48-bit and 57-bit address spaces and the canonical check.</figcaption></figure>

Accessing a non-canonical address does not raise a page fault rather it will raise a [general protection fault](https://cdrdv2.intel.com/v1/dl/getContent/671190). With 5-level paging, 57 bits are translated and bits 63:56 must equal bit 56, which is the same sign extension from bit 56 instead of bit 47. The operating system chooses between 4 and 5 levels at boot, as the bit in the CR4 register that turns it on cannot be changed once the CPU is in 64-bit mode.[^la57]

[^la57]: Linux's [x86-64 memory map](https://docs.kernel.org/arch/x86/x86_64/mm.html) shows both halves in practice, for both 4-level and 5-level paging.

## The Walk

On AMD64, the outermost map is found through the CPU's CR3 register, which holds its physical address. From there, each 9-bit index is the key into one map, and each entry holds the physical address of the next map, until the last entry gives the frame. The hardware does this walk itself, with no help from the operating system.

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm03_x86_walk-narrow.svg"><img src="/images/memory-allocation-strategies/vm03_x86_walk.svg" alt="An AMD64 4-level page walk"></picture><figcaption>A 4-level walk of the address 0x0000_7E09_7227_6ABC, from CR3 to the byte.</figcaption></figure>

The four levels are called the PML4, the page-directory-pointer table (PDPT), the page directory (PD), and the page table (PT)[^names]. With 5-level paging, a PML5 sits on top, indexed by bits 56:48.

[^names]: Intel's names for these get no better with time. "Page map level 4" is at least honest.

The walk can stop early. If the PS bit is set in a PD entry, the value at that level is the answer rather than another map, and it maps a whole 2 MiB page. In a PDPT entry, it maps a 1 GiB page, where the CPU supports it. The bits that would have been the remaining keys become part of the offset instead. There are no 512 GiB pages.

## The Page-Table Entry

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm04_x86_pte-narrow.svg"><img src="/images/memory-allocation-strategies/vm04_x86_pte.svg" alt="Format of an AMD64 page-table entry"></picture><figcaption>The page-table entry from the walk and the 2 MiB page-directory entry it becomes with PS = 1.</figcaption></figure>

<!-- TODO: a paragraph per group: present, permissions, memory type, accessed/dirty, global, address, the bits for the OS, PK and XD. -->

* **P.** If it is clear, every access faults, and the other 63 bits are free for the operating system to use (e.g. to record where a page lives on disk).
* **R/W and U/S.** A page is writable only if R/W is set at *every* level and user-accessible only if U/S is set at every level. XD set at *any* level makes it non-executable.
* **A and D.** The CPU sets the accessed bit in every entry it uses and the dirty bit in the leaf on the first write. The operating system clears them to find out which pages are in use.
* **PWT, PCD, PAT.** Together they form a 3-bit index into the PAT register, which picks the memory type. For a programmer, the three that matter are write-back (normal memory), uncached, and write-combining.
* **G.** A global page's TLB entry survives a change of CR3. The kernel's own mappings are marked global.

## Pointer Tagging

The canonical rule only applies at the moment an address is used to access memory. Until then, a pointer is just a 64-bit value, so software is free to store a tag in its top 16 bits, as long as it restores the canonical form before dereferencing it. Masking the tag off is enough for a pointer into user space, as bit 47 is 0, but in general the pointer must be sign-extended again. There are two common ways to do this. The first shifts the tag out and then shifts back with a signed shift, which copies bit 47 into the top bits on the way down.[^shift]

[^shift]: Right-shifting a negative signed integer is implementation-defined in C (before C23), but every AMD64 compiler does an arithmetic shift, which copies the sign bit down.

```c
// Strip a 16-bit tag by shifting it out and sign-extending back
uintptr_t untag_shift(uintptr_t p) {
	return (uintptr_t)((intptr_t)(p << 16) >> 16);
}
```

The second masks the tag off and then sign-extends bit 47 directly. Flipping bit 47 and then subtracting it again leaves a 0 bit unchanged, but turns a 1 bit into a borrow that runs all the way up, setting every bit above it. This only gives copies of bit 47 if bits 63:48 start out as 0, as otherwise the tag is either left untouched or has the borrow taken from it, which is why the tag must be masked off first. This uses only unsigned arithmetic, so it has no implementation-defined behaviour, and it works for any sign bit, not just one that lines up with a shift.

```c
// Strip a 16-bit tag by masking it off and sign-extending bit 47
uintptr_t untag_mask(uintptr_t p) {
	uintptr_t const m = (uintptr_t)1 << 47;
	p &= (m << 1) - 1;  // clear the tag, as the next line cannot
	return (p ^ m) - m; // fill bits 63:48 with copies of bit 47
}
```

Newer CPUs can relax the rule themselves for data accesses, which saves the untagging. Intel's [*Linear Address Masking*](https://lwn.net/Articles/902526/) ignores bits 62:57 or 62:48, and AMD's [*Upper Address Ignore*](https://kib.kiev.ua/x86docs/AMD/MISC/69207-r1.00.pdf) does much the same. Both are opt-in, and both keep bit 63 in the check, so a tagged user pointer can never pass for a kernel one.[^lam] Instruction fetches still need canonical addresses.

[^lam]: Linux supports the 57-bit mode of Linear Address Masking from 6.4, enabled per process with `arch_prctl(ARCH_ENABLE_TAGGED_ADDR)`. AMD's first version of Upper Address Ignore ignored all of bits 63:57 and never made it into Linux, after kernel developers [objected to exactly that](https://lore.kernel.org/lkml/20220310111545.10852-1-bharata@amd.com/T/). Version 2, which is AMD publication 69207, keeps bit 63 checked like Intel's.

# ARM64

ARM64 does the same job with different choices, and the differences are instructive.

## Two Address Ranges

Instead of one outermost map, ARM64 has two, one found through TTBR0_EL1 for the lower range and one through TTBR1_EL1 for the upper range. Bit 55 of the address chooses which map to look in. The kernel's map never needs to be linked into each process's map, because it is a separate map of its own. Linux's [arm64 memory layout](https://docs.kernel.org/arch/arm64/memory.html) shows how the two ranges are used.

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm06_arm64_ranges-narrow.svg"><img src="/images/memory-allocation-strategies/vm06_arm64_ranges.svg" alt="The two ARM64 address ranges"></picture><figcaption>Bit 55 picks the root, and with top byte ignore turned on, bits 63:56 are not checked.</figcaption></figure>

Each range is 2<sup>(64 - TxSZ)</sup> bytes, set by T0SZ and T1SZ in TCR_EL1. With both set to 16, each range is 256 TiB, so the two halves together are twice what AMD64 gives at 48 bits. With [*top byte ignore*](https://docs.kernel.org/arch/arm64/tagged-pointers.html), bits 63:56 are not checked at all, which is what pointer authentication and memory tagging build upon.

## Granules

ARM64 also lets the operating system choose the page size, which ARM calls the *granule*, from 4 KiB, 16 KiB, or 64 KiB. A bigger granule means a bigger offset, bigger tables, and fewer levels.

![How the granule changes the split of a 48-bit ARM64 virtual address](/images/memory-allocation-strategies/vm07_arm64_granules.svg#center)

The fields for the two ranges are set separately, with TG0 and TG1, and in a fit of whimsy the two fields use different encodings for the same sizes[^tg-encodings].

[^tg-encodings]: TG0 uses 00 for 4 KiB, 01 for 64 KiB, and 10 for 16 KiB. TG1 uses 10 for 4 KiB, 11 for 64 KiB, and 01 for 16 KiB. I am sure there was a reason. Linux's [sysreg](https://raw.githubusercontent.com/torvalds/linux/master/arch/arm64/tools/sysreg) file lists both.

<!-- TODO: blocks (1 GiB/2 MiB, 32 MiB, 512 MiB) and the contiguous bit table. -->

## The Descriptor

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm08_arm64_descriptor-narrow.svg"><img src="/images/memory-allocation-strategies/vm08_arm64_descriptor.svg" alt="Format of an ARM64 stage 1 page descriptor"></picture><figcaption>A level 3 page descriptor mapping the same frame as the AMD64 example.</figcaption></figure>

Two differences from AMD64 stand out.[^desc]

[^desc]: Linux's [pgtable-hwdef.h](https://raw.githubusercontent.com/torvalds/linux/master/arch/arm64/include/asm/pgtable-hwdef.h) has every descriptor bit as a named constant.

* **The memory type is a clean index.** The descriptor holds a 3-bit AttrIndx, which selects one of eight attributes in the MAIR_EL1 register. AMD64 does the same with its PAT register, but its three index bits are scattered across the entry, for historical reasons.
* **Access and dirty tracking is optional in hardware.** With an access flag of 0, the first access faults and software sets the flag, unless the hardware manages it with [FEAT_HAF](https://developer.arm.com/documentation/ddi0601/latest/AArch64-Registers/ID-AA64MMFR1-EL1--AArch64-Memory-Model-Feature-Register-1), or with FEAT_HAFDBS, which tracks dirty state as well. Dirty state is a trick. A writable page is mapped read-only with DBM set, and the hardware clears AP[2] on the first write. "Dirty" means DBM = 1 and AP[2] = 0.

<!-- TODO: ASIDs in TTBR, nG; LVA/LPA2; PAuth, MTE. -->

# AMD64 versus ARM64

The two architectures make different choices at almost every level of the map, but the biggest practical difference is in how a stale translation is forgotten.

| | AMD64 | ARM64 |
|---|---|---|
| Outermost maps | One, found through CR3 | Two, found through TTBR0_EL1 and TTBR1_EL1 |
| Address bits | 48, or 57 with 5-level paging | 48 per range, or 52 on newer CPUs |
| Unused top bits | Must copy the top address bit | Must copy bit 55, or are ignored with top byte ignore |
| Page size | 4 KiB | 4, 16, or 64 KiB, chosen by the operating system |
| Larger pages | 2 MiB and 1 GiB | Blocks, whose sizes depend on the granule, and runs of contiguous entries |
| Memory type | Three scattered bits index the PAT register | A 3-bit field indexes the MAIR_EL1 register |
| Accessed and dirty bits | Always set by the hardware | Set by software on a fault, or by the hardware where supported |
| No-execute | One bit, XD | Separate bits for the kernel and for user space |
| Address-space tags | 12-bit PCID | 8-bit or 16-bit ASID |
| Invalidating other cores | Interrupts, or `INVLPGB` on newer AMD CPUs | Broadcast `TLBI` instructions |
| Changing a valid mapping | Write the new entry, then invalidate | Break-before-make |
| Page fault | Exception 14, with CR2 and an error code | Data or instruction abort, with FAR_EL1 and ESR_EL1 |
| Pointer tagging | Opt-in on newer CPUs, with LAM or UAI | Top byte ignore, since the first ARMv8 |

## TLB Invalidation

On AMD64, the operating system invalidates one page with [`INVLPG`](https://www.felixcloutier.com/x86/invlpg), or everything that is not global by [reloading CR3](https://www.felixcloutier.com/x86/mov-1). With PCIDs (process-context identifiers), entries are tagged with one of 4096 address-space IDs, so switching processes does not have to throw the TLB away, and [`INVPCID`](https://www.felixcloutier.com/x86/invpcid) can invalidate by tag.

On ARM64, invalidation is an instruction that the hardware broadcasts to every core, such as `TLBI VAE1IS` and friends, bracketed by barriers.

```
// Change a page-table entry, then invalidate it on every core
dsb ishst          // make the new entry visible to the walkers
tlbi vae1is, x0    // invalidate this VA (and ASID) on every core
dsb ish            // wait for the invalidation to complete
isb                // and for this core to see it
```

Changing a valid mapping to a different valid mapping needs *break-before-make*, which means writing an invalid entry, invalidating it, and only then writing the new one.[^bbm]

[^bbm]: The Arm ARM, section D8.17.1, "Using break-before-make when updating translation table entries". Linux's [tlbflush.h](https://github.com/torvalds/linux/blob/master/arch/arm64/include/asm/tlbflush.h) has the real sequences, with every barrier explained. It uses `TLBI VALE1IS`, the leaf-only form, for a single user page.

This matters most when a mapping changes on a machine with many cores, as every core may have the old translation cached and every core must forget it.

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm10_tlb_shootdown-narrow.svg"><img src="/images/memory-allocation-strategies/vm10_tlb_shootdown.svg" alt="TLB shootdown on AMD64 and ARM64"></picture><figcaption>A TLB shootdown, with interrupts on AMD64 and broadcast invalidation on ARM64.</figcaption></figure>

Historically, x86 has had no broadcast invalidation, so the operating system sends an inter-processor interrupt to every other core, each of which invalidates and acknowledges. AMD added `INVLPGB` and `TLBSYNC` with Zen 3, and Linux has used them [since 6.15](https://kernelnewbies.org/Linux_6.15). Intel's answer, [Remote Action Request](https://intel.com/content/dam/develop/external/us/en/documents/341431-remote-action-request-white-paper.pdf), is not yet in Linux.

<!-- TODO: KPTI and Meltdown as the reason PCID suddenly mattered (Linux 4.15). SMEP/SMAP in a sentence. -->

# Virtualization

Under a hypervisor, the guest's page tables produce *guest-physical* addresses, which must themselves be translated by the host's own tables, which are [Intel's extended or AMD's nested page tables](https://docs.kernel.org/virt/kvm/x86/mmu.html) on AMD64 and [stage 2 tables](https://developer.arm.com/documentation/102142/0100/Stage-2-translation) on ARM64. Every guest table access needs a host walk of its own.

![A two-dimensional page walk under virtualization](/images/memory-allocation-strategies/vm11_nested_walk.svg#center)

With *n* guest levels and *m* host levels, a TLB miss can take (*n* + 1)(*m* + 1) - 1 memory references, which is 24 with four levels on each side.[^2d] Page-walk caches hide most of this in practice.

[^2d]: Bhargava et al., ["Accelerating Two-Dimensional Page Walks for Virtualized Systems"](https://pages.cs.wisc.edu/~remzi/Classes/838/Spring2013/Notes/twodimwalk.pdf), ASPLOS 2008.

# What the Operating System Adds

The hardware only translates. Everything else is policy, and the operating system's policy is what you actually program against.

## Page Faults

A page fault is the look-up failing, either because the key is missing or because its value does not allow this kind of access.

On AMD64, it is exception 14. The CPU puts the faulting address in CR2 and pushes an error code saying why. It records whether the page was present, whether the access was a write, whether it came from user mode, whether it was an instruction fetch, and whether a protection key refused it.[^pf-bits]

[^pf-bits]: Linux names every bit of the error code in [trap_pf.h](https://raw.githubusercontent.com/torvalds/linux/master/arch/x86/include/asm/trap_pf.h), which is easier to read than the manuals' tables.

On ARM64, it is a synchronous exception, either a data abort or an instruction abort. The faulting address goes in FAR_EL1 and the reason in ESR_EL1, which says whether the translation was missing, the access flag was clear, or the permissions refused it, and at which level of the map, as well as whether the access was a write.[^arm-pf]

[^arm-pf]: Linux's [arm64 fault handler](https://github.com/torvalds/linux/blob/master/arch/arm64/mm/fault.c) decodes every one of these with a table of handlers, one per fault status code.

On either, that is everything the operating system needs to decide whether the fault was a bug or simply a page it had not filled in yet.

## The Life of a Page

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm12_page_life-narrow.svg"><img src="/images/memory-allocation-strategies/vm12_page_life.svg" alt="The life of a page"></picture><figcaption>The life of a page and what it costs in each state.</figcaption></figure>

A page of memory goes through a few states. *Reserving* takes a range of addresses and nothing else. *Committing* is the operating system promising that there will be memory for those pages when they are touched, though no physical frame is used yet. On the *first touch*, a page fault hands the page a zeroed frame. Under memory pressure, the frame may be taken away and the contents written to disk, to be faulted back in later.

![Copy-on-write after fork](/images/memory-allocation-strategies/vm13_copy_on_write.svg#center)

The same indirection gives copy-on-write. After `fork`, the child gets a copy of the parent's map, not of its memory. Both maps hold the same frames, marked read-only, and a frame is only copied when one of them writes to it.

<!-- TODO: minor versus major faults; file-backed versus anonymous; the working set. -->

## What Commit Means

The central policy question is what *commit* means. Windows counts every committed page against a commit limit (RAM plus the page files) and refuses to commit past it.[^commit-limit] Linux, by default, will promise more than it has and deal with the consequences later. macOS keeps no commit count at all.

[^commit-limit]: Mark Russinovich's [Pushing the Limits of Windows: Virtual Memory](https://learn.microsoft.com/en-us/archive/blogs/markrussinovich/pushing-the-limits-of-windows-virtual-memory) is still the best explanation of the commit limit.

<div class="fleuron">&#10086;</div>

# Windows

Windows exposes the states directly. A range is [reserved, then committed](https://learn.microsoft.com/en-us/windows/win32/memory/page-state), with [`VirtualAlloc`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc).

```c
// Reserve 1 GiB of address space, then commit the first 64 KiB of it
void *base = VirtualAlloc(NULL, 1<<30, MEM_RESERVE, PAGE_NOACCESS);
VirtualAlloc(base, 64<<10, MEM_COMMIT, PAGE_READWRITE);
```

* Pages are 4 KiB, but reservations are made in units of 64 KiB, a holdover from the DEC Alpha[^alpha].
* [`VirtualFree`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualfree) with `MEM_DECOMMIT` keeps the range reserved. `MEM_RELEASE` must be given the original base and a size of 0 and releases the whole reservation.
* A commit fails up front if it would pass the commit limit. There is no overcommit.

[^alpha]: The Alpha AXP built 32-bit constants from two 16-bit halves, so 64 KiB alignment meant the bottom half of a relocated address never changed. Raymond Chen [tells the story](https://devblogs.microsoft.com/oldnewthing/20031008-00/?p=42223).

<!-- TODO: PAGE_GUARD and stack growth; MEM_RESET and Offer/Discard; large pages and SeLockMemoryPrivilege; VirtualAlloc2 and placeholders; VirtualQuery; 128 TB user VA. -->

# Linux

Linux has no separate reserve and commit calls. Everything is [`mmap`](https://man7.org/linux/man-pages/man2/mmap.2.html), and the reserve-then-commit idiom is a mapping that is inaccessible and not charged, which is later made accessible.

```c
// Reserve: no access, no commit charge
void *base = mmap(NULL, 1<<30, PROT_NONE, MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE, -1, 0);
// Commit: the pages become writable (and charged)
mprotect(base, 64<<10, PROT_READ|PROT_WRITE);
```

**Note:** once the pages have been touched, `mprotect(PROT_NONE)` does *not* give the commit charge back, and neither does [`MADV_DONTNEED`](https://man7.org/linux/man-pages/man2/madvise.2.html).[^mprotect] To decommit properly, map fresh `PROT_NONE` pages over the range with `MAP_FIXED`, as a private mapping that is not writable is never charged.

[^mprotect]: `mprotect_fixup` in [mm/mprotect.c](https://github.com/torvalds/linux/blob/master/mm/mprotect.c) only gives the charge back for anonymous memory that has never been touched, and `accountable_mapping` in [mm/vma.c](https://github.com/torvalds/linux/blob/master/mm/vma.c) only charges private writable mappings.

Whether a commit can fail depends on [`vm.overcommit_memory`](https://docs.kernel.org/mm/overcommit-accounting.html). In the default heuristic mode and in "always" mode, running out of memory does not show up as an error from `mmap`. It shows up later, at a page fault, as the OOM killer picking a victim, which [need not be the process that faulted](https://docs.kernel.org/admin-guide/sysctl/vm.html#oom-kill-allocating-task). Only in strict mode (2) do you get `ENOMEM` up front.

<!-- TODO: MADV_DONTNEED versus MADV_FREE; hugetlbfs, THP, mTHP; page size on arm64 is a build option (sysconf, jemalloc); /proc/self/maps. -->

# macOS

macOS has both `mmap` and [the Mach layer](https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/mach/mach_vm.defs) underneath it (`mach_vm_allocate`, `mach_vm_protect`, `mach_vm_remap`). There is [no commit step](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/ManagingMemory/Articles/MemoryAlloc.html) and no commit limit. Memory is compressed, then swapped, and when the swap runs out, processes are killed.

On Apple silicon, pages are 16 KiB, not 4 KiB. Apple's [advice](https://developer.apple.com/documentation/apple-silicon/addressing-architectural-differences-in-your-macos-code) is to read `vm_page_size` rather than assume. Code that hard-codes 4096 breaks, with [jemalloc's build-time page size](https://github.com/BurntSushi/ripgrep/issues/2180) being the famous case.[^asahi]

[^asahi]: Asahi Linux, which runs on the same hardware with 16 KiB pages, keeps a [list of software that broke](https://asahilinux.org/docs/sw/broken-software/).

<!-- TODO: MAP_JIT and pthread_jit_write_protect_np; MADV_DONTNEED does not zero; no superpages on arm64; 4 GiB __PAGEZERO. -->

# Operating Systems Compared

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm14_os_calls-narrow.svg"><img src="/images/memory-allocation-strategies/vm14_os_calls.svg" alt="Reserve, commit, decommit, release on Windows, Linux and macOS"></picture><figcaption>One range through reserve, commit, use, decommit, and release, on each operating system.</figcaption></figure>

<!-- TODO: the full comparison table (protect, huge pages, page size, granularity, overcommit, where out-of-memory surfaces). -->

# Conclusion

Virtual memory is a nested hash map from pages to frames, which the hardware looks up for you and caches in the TLB. AMD64 and ARM64 differ in the details (one root or two, one page size or three, interrupts or broadcast invalidation), but the shape is the same. The real differences a programmer meets are in the operating system and mostly come down to one policy, which is what it means to commit memory.

In the next article, I will use all of this in practice to build a portable virtual memory layer, an arena that grows without ever moving, guard pages, and a ring buffer that never wraps.

# Further Reading

* The [Intel SDM](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) ([volume 3A](https://cdrdv2.intel.com/v1/dl/getContent/671190), chapters 4 and 5) and [AMD's APM](https://www.scs.stanford.edu/~zyedidia/docs/x86/amd-manual.pdf) (volume 2, chapter 5), which cover everything about AMD64 paging and more.
* [Fabian Giesen's "The Magic Ring Buffer"](https://fgiesen.wordpress.com/2012/07/21/the-magic-ring-buffer/), for a taste of what this makes possible.
* The [Arm ARM](https://developer.arm.com/documentation/ddi0487/latest/) (DDI 0487), the VMSAv8-64 chapter, with [the register descriptions](https://developer.arm.com/documentation/ddi0601).
* Linux's documentation on [overcommit accounting](https://docs.kernel.org/mm/overcommit-accounting.html), [transparent huge pages](https://docs.kernel.org/admin-guide/mm/transhuge.html), and [hugetlbpage](https://docs.kernel.org/admin-guide/mm/hugetlbpage.html).
* Microsoft's [memory management](https://learn.microsoft.com/en-us/windows/win32/winprog64/memory-management) pages and Mark Russinovich's [Pushing the Limits of Windows: Virtual Memory](https://learn.microsoft.com/en-us/archive/blogs/markrussinovich/pushing-the-limits-of-windows-virtual-memory).
* Apple's [Addressing Architectural Differences in Your macOS Code](https://developer.apple.com/documentation/apple-silicon/addressing-architectural-differences-in-your-macos-code) and the [XNU source](https://github.com/apple-oss-distributions/xnu).
* Bhargava et al., ["Accelerating Two-Dimensional Page Walks for Virtualized Systems"](https://pages.cs.wisc.edu/~remzi/Classes/838/Spring2013/Notes/twodimwalk.pdf), for what virtualization does to all of this.

<!-- TODO: a general introduction worth pointing at (e.g. OSTEP's chapters on paging and TLBs, or Drepper's "What Every Programmer Should Know About Memory"); check the links first. -->
