---
{
	"title": "Virtual Memory",
	"slug": "memory-allocation-strategies-007",
	"author": "Ginger Bill",
	"date": "2026-12-11",
	"series": [
		"Memory Allocation Strategies"
	],
	"part": 7,
	"categories": [
		"memory allocation theory"
	],
	"tags": [
		"memory allocation theory odin c"
	],
	"tables": "ruled",
	"image": "/images/memory-allocation-strategies-007.jpg"
}
---

In the previous article, we looked at the [buddy allocator](/article/2021/12/02/memory-allocation-strategies-006/), and at the end of it I did say that the next set of articles would discuss virtual memory, covering how it works, how you can utilize it, and its general benefits. Well, I am only five years late, which I guess is better late than never.

In the very [first article](/article/2019/02/01/memory-allocation-strategies-001/) of the series, I explained that the model of memory which splits things into "the stack" and "the heap" is not a good way of thinking about things any more, and that the better way to think about it is as a unified linear address space that you can split however you like. This is all because modern machines now utilize something called virtual memory[^atlas]. In this article, I will explain how that address space actually works, how the hardware translates addresses, how the operating system builds on top of it, and how your operating system of choice exposes it. In the next article on virtual memory, I will use all of this to show you how to build allocation strategies based on virtual memory directly.

[^atlas]: Virtual memory is not new at all, and in fact the first machine to have it was the [Atlas](https://ethw.org/Milestones:Atlas_Computer_and_the_Invention_of_Virtual_Memory,_1957-1962) in 1962, whose designers called it a [*one-level store*](https://tcm.computerhistory.org/ComputerTimeline/Chap23_atlas_CS1_10CS2.pdf).

Note that throughout this article, I will be talking about 64-bit systems. The same principles do apply to 32-bit systems too, but it is just the specifics that will differ. For anyone who wants those specifics, in a later article, I will go through how AMD64 (x86-64) and ARM64 (AArch64) actually implement all of this.

# The Point of Virtual Memory

Every process is given its own *virtual* address space by the operating system. These addresses are not the hardware addresses directly, rather the hardware maps each of these *virtual* addresses onto a *physical* address on every single access. Two processes can have exactly the same virtual address, but that (virtual) address maps to completely different physical memory.

![Two virtual address spaces mapped onto one physical memory](/images/memory-allocation-strategies/vm01_address_spaces.svg#center)

That extra step of mapping every address is what makes virtual memory *extremely* useful, and nearly everything it offers comes from one of three properties.

* **Isolation.** A process cannot touch memory it has no mapping for (including the memory of other processes).
* **A large linear address space.** Each process gets around 128 TiB, sometimes more, regardless of how much RAM there is, meaning you can utilize any address for your specific needs.
* **Indirection.** Because every access goes through a look-up table, the operating system can change what is behind an address without the program needing to know. This lovely property allows for numerous things such as lazy allocation, shared memory, copy-on-write, and paging to disk[^not-even-ram].

[^not-even-ram]: The memory behind an address does not even have to be in RAM.

Memory is translated in fixed-size chunks, where something called a *page* of virtual memory is mapped onto a *frame* of physical memory. These address mappings are stored in *page tables*, which are then read by the CPU's *memory management unit*, and the most recently used translations are cached in the *translation lookaside buffer* (TLB). If a translation for an address is missing or the access is not allowed, the CPU will raise a *page fault*, and then the operating system decides what happens[^manuals].

[^manuals]: For the hardware details, I have relied on Intel's [SDM](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html), AMD's [APM](https://www.scs.stanford.edu/~zyedidia/docs/x86/amd-manual.pdf), and Arm's [Architecture Reference Manual](https://developer.arm.com/documentation/ddi0487/latest/).

# Translation by Pages

A virtual address can be read as two parts since memory is mapped a whole page at a time. The low bits say where the byte is *within* its page (called the *offset*). The rest of the bits say *which* page it is (the *page number*). With 4 KiB pages, the offset is the bottom 12 bits, since 2<sup>12</sup> is 4096, and the page number is everything above it[^page-size].

Only the page number is translated since a byte sits at the same offset in the frame as it did in the page, meaning the offset is just "carried across".

![A virtual address split into a page number, which is translated, and an offset, which is not](/images/memory-allocation-strategies/vm02a_page_offset-static.svg#center)

[^page-size]: On AMD64, 4 KiB is the only base page size, but a program can still ask for larger pages for particular allocations ([Linux](https://docs.kernel.org/admin-guide/mm/transhuge.html), [Windows](https://learn.microsoft.com/en-us/windows/win32/memory/large-page-support)). On ARM64, the operating system picks the page size itself, and macOS uses 16 KiB.

A good way to conceptualize the structure is that it is effectively a *hash map* from virtual page numbers to frames. Now a single flat map would be daft, since one entry for every possible page in a 48-bit address space would require 2<sup>36</sup> entries of 8 bytes each, which would mean every process needs 512 GiB just to describe its memory. So instead of a single map, it is a hash map *of* hash maps *of* hash maps *of* hash maps (four levels deep on a typical 64-bit machine).

The page number is split into pieces (one for each level) and each piece is the key at its level. The diagrams in this article use AMD64 with 4 KiB pages, where there are four levels with 9-bit keys[^levels].

[^levels]: The number of levels and the size of each key depend on the architecture, the page size, and how much of the address is used. ARM64 with 4 KiB pages has exactly the same shape as AMD64. I will go into how these differ in a later article.

![Splitting a 48-bit AMD64 virtual address into page-table indices](/images/memory-allocation-strategies/vm02_va_split-static.svg#center)

Conceptually you can then think of translation as four nested look-ups:

```c
frame = page_tables[pml4_index][pdpt_index][pd_index][pt_index];
physical_address = frame + offset;
```

However the analogy is just that—an analogy—and each of those maps is an odd kind of hash map.

* **The hash is "free".** Each key is just 9 bits of the address, used directly as an index into an array of 512 entries (exactly one page), meaning there are no collisions nor resizing.
* **The value is usually another map.** Each level holds the address of the next map down, with the last one holding the frame. An outer level can also hold the answer itself in place of a whole inner map, which maps a much larger *huge page* (2 MiB or 1 GiB on AMD64).
* **Maps only exist where they are needed.** Unused parts of the address space have no inner maps at all, and neighbouring pages share the same inner maps (512 consecutive pages all live in one last-level map). This is why a process using a few megabytes needs only a handful of pages of page table, and why a walk is usually cheaper than a random read per level, since the upper levels it keeps reusing tend to stay in the CPU's caches.
* **Every value carries permissions.** Each entry, at every level, has permission bits, and a page is only writable if every map on the way to it says so.

![Page tables as nested maps and the TLB as a cache of the flattened look-up](/images/memory-allocation-strategies/vm02b_nested_maps.svg#center)

There will be some computer scientists who will tell me that this is actually a [radix tree](https://wikipedia.org/wiki/Radix_tree)[^radix], and they would be right. But I think the conceptualization as a nested hash map whose hash is just "some of the bits" is the more useful way to think about it because it makes everything else obvious. For example, the TLB is a cache of the look-up, a huge page is a value stored at an outer level, and two processes sharing memory are two maps holding the same value.

[^radix]: A trie keyed by 9-bit digits, if you want to be "so cool" [at parties](https://knowyourmeme.com/memes/i-wish-i-was-at-home-they-dont-know).

# The TLB

Doing a read from memory for every level of the map, on every single memory access, would be awful. To make things quicker for the CPU, it does what anyone would do with an expensive look-up: it just caches the answer. The TLB is a small cache of the *flattened* "map" from the whole virtual page number straight to the frame with no extra levels needed at all.

```c
// Conceptually, what the TLB caches
frame = tlb[virtual_page_number];
```

![The TLB, where a miss walks the page tables and a hit does not](/images/memory-allocation-strategies/vm09_tlb.svg#center)

A hit to the cache is "free", whereas a miss means doing every look-up in turn, which is called *walking* the page tables (which I will explain in a later article). After all of this, the answer is cached for next time, and like every cache, the hard part is invalidation[^hard]. The hardware does not keep the TLB coherent with the page tables, which means that when the operating system changes a page-table entry, it must invalidate the cached copy itself. On a machine with several cores, every other core that might hold a copy has to be told to drop it too, which is a big part of why decommitting or unmapping memory is rarely as cheap as it looks[^shootdown].

[^shootdown]: This is called a *TLB shootdown*, and on x86 it is done by interrupting the other cores (section 4.10.5 of Intel's [SDM](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html)). The cost also depends on how many pages change. Linux on x86 [invalidates](https://docs.kernel.org/arch/x86/tlb.html) them one at a time up to 33 pages and flushes the whole TLB beyond that.

[^hard]: Phil Karlton [famously said](https://martinfowler.com/bliki/TwoHardThings.html) that there are only two hard things in computer science, cache invalidation, and naming things.

## Page Size and the Caches

The amount of memory that the TLB covers (its *reach*) is its number of entries times the page size. This is where huge pages can matter because a 2 MiB page covers 512 times as much as a 4 KiB one with the same entry.

The page size also limits how big a fast [L1 cache](https://www.akkadia.org/drepper/cpumemory.pdf) can be. Each *way* of the cache can be no bigger than a page, which means the only way to grow the cache is to add more ways[^vipt].

[^vipt]: This is what keeps a typical L1 cache free of aliasing. Biswabandan Panda's [lecture on virtually indexed caches](https://www.cse.iitk.ac.in/users/biswap/CS422/L19-VC.pdf) shows why.

# What the Operating System Adds

The hardware's job ends at translating addresses, and everything else is *policy* that is up to the operating system to decide. Which pages exist? When do they get real memory? What happens when memory runs out?

## Page Faults

A page fault is simply the look-up failing, either because the page has no entry at all or because its entry does not allow what the program just tried to do, such as writing to a read-only page. When that happens, the CPU stops the program and tells the operating system where it happened and why, for example whether the page was there at all, whether it was a write, and whether it came from user code.

This is all the information the operating system needs to tell a bug apart from a page it simply had not filled in yet. Most page faults are not bugs at all, and in fact they are just how memory lazily gets handed out.

They are usually cheap too, because the operating system can deal with most of them without going anywhere near the disk, by handing out a zeroed frame on first touch or by pointing at a page that another process already has in memory (these are called *minor* faults). The expensive ones are *major* faults, where the page has to be read in from disk before the program can carry on[^faults].

[^faults]: Windows calls them [soft and hard faults](https://learn.microsoft.com/en-us/windows/win32/memory/working-set). Linux counts them separately in [`getrusage`](https://man7.org/linux/man-pages/man2/getrusage.2.html).

A major fault has to get the page from somewhere, and where that is depends on what was behind the page to begin with. Most of the memory a program allocates is *anonymous* (there is no file behind it) and starts out as zeros. When anonymous memory gets pushed out of RAM, there is nowhere else for it to live, which means it has to be written out to the page file (or *swap*) and read back in later. Memory mapped from a file (like your program's own code) does not have that problem because the file is already sitting on disk. If a page has not been changed, then the operating system can just throw it away and read it back in from the file the next time you need it.

## The Life of a Page

Before a page holds any data at all, a program has to go through a couple of steps. It starts by *reserving* a range, which gets it the addresses themselves and nothing else, and later *commits* whichever parts of that range it actually wants to use. This committing stage is the operating system promising that there will be memory for those pages once they are used, which does not necessarily mean any physical memory has been handed out yet.

That only happens on the *first touch*, when the page faults and the operating system gives it a frame full of zeros. If memory gets tight later on, the operating system can take that frame away again, write its contents to disk, and fault it back in when it is next needed. An operating system that *overcommits* makes more of these promises than it has memory to keep, with the bet that not every committed page will actually be used[^overcommit].

[^overcommit]: Windows never does this and a commit simply fails once the promises would run past the memory it has.

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm12_page_life-narrow.svg"><img src="/images/memory-allocation-strategies/vm12_page_life.svg" alt="The life of a page"></picture><figcaption>The life of a page and what it costs in each state.</figcaption></figure>

All of this coming and going is why asking how much memory a program uses is a surprisingly slippery question. A program can reserve terabytes and commit gigabytes, but what actually matters to the machine is how many of its pages are sitting in RAM right now (called its *working set*[^working-set]).

[^working-set]: This is Microsoft's term, from its page on [working sets](https://learn.microsoft.com/en-us/windows/win32/memory/working-set). Linux calls it the *resident set size*.

## Copy-on-Write

As every access goes through the page tables, two processes' page tables can point at the same frames without either process knowing, and that is all copy-on-write needs. When a process calls `fork`, the child does not get a copy of the parent's memory, only a copy of its page tables. Both sets of page tables point at the same frames, now marked as read-only.

Only when one of the processes writes to a shared page does a fault happen, and the operating system then makes a copy of that one page for the process. This is very cheap in practice, since a lot of memory is never written to again after a `fork` (and a child that immediately starts another program copies almost nothing[^fork]).

[^fork]: Only the few pages the child writes to before the new program starts, such as its stack. `fork` still has to copy the page tables themselves, which is what [`vfork`](https://man7.org/linux/man-pages/man2/vfork.2.html) avoids, and shared mappings are never made read-only at all.

Copy-on-write also gives a program its own copy of a file it has mapped privately, such as the writable data of a shared library or DLL ([`MAP_PRIVATE`](https://man7.org/linux/man-pages/man2/mmap.2.html) on Linux and macOS, [`PAGE_WRITECOPY`](https://learn.microsoft.com/en-us/windows/win32/memory/memory-protection-constants) on Windows). That is how copy-on-write shows up on Windows, which has no `fork` at all.

![Copy-on-write after fork](/images/memory-allocation-strategies/vm13_copy_on_write.svg#center)

## The Meaning of "Commit"

The biggest difference between operating systems is what *commit* actually means. Windows counts every committed page against a commit limit (RAM plus the page files)[^commit-limit], Linux overcommits by default, and macOS keeps no commit count at all.

[^commit-limit]: Mark Russinovich's [Pushing the Limits of Windows: Virtual Memory](https://learn.microsoft.com/en-us/archive/blogs/markrussinovich/pushing-the-limits-of-windows-virtual-memory) is still the best explanation of the commit limit.

<div class="fleuron">&#10086;</div>

# Operating Systems

Everything so far applies to every operating system, but how each one exposes that functionality differs in subtle ways. Below I briefly demonstrate how Windows, Linux, and macOS do virtual memory, with the same example each time, reserving 1 GiB of address space and committing the first 64 KiB of it.

## Windows

Windows is the most direct of the three because the [states from the life of a page](https://learn.microsoft.com/en-us/windows/win32/memory/page-state) are its API. [`VirtualAlloc`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc) reserves and commits, and [`VirtualFree`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualfree) decommits and releases[^win-more].

[^win-more]: Each process gets 128 TiB of address space, which Microsoft lists in its [memory limits](https://learn.microsoft.com/en-us/windows/win32/memory/memory-limits-for-windows-releases). [Large 2 MiB pages](https://learn.microsoft.com/en-us/windows/win32/memory/large-page-support) are available too, but only to a process with the "lock pages in memory" privilege, and `VirtualAlloc2` can also ask for [huge pages](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-mem_extended_parameter).

```c
// Reserve 1 GiB
void *base = VirtualAlloc(NULL, 1<<30, MEM_RESERVE, PAGE_NOACCESS);

// Commit the first 64 KiB
VirtualAlloc(base, 64<<10, MEM_COMMIT, PAGE_READWRITE);

// Give the memory back
VirtualFree(base, 64<<10, MEM_DECOMMIT);

// Give the addresses back
VirtualFree(base, 0, MEM_RELEASE);
```

There are two quirks worth knowing about with Windows (with respect to virtual memory, not all of the madness of Windows). A reservation always starts on a 64 KiB boundary even though pages are 4 KiB (a holdover from the DEC Alpha[^alpha]), which means reserving a single page wastes the rest of that 64 KiB of address space. And a reservation can only be released all at once, which is why `MEM_RELEASE` takes the original base address and a size of `0`[^placeholder].

[^placeholder]: Since Windows 10 version 1803, [`VirtualAlloc2`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc2) can reserve a *placeholder* instead, which can be split and released in parts, and [`MapViewOfFile3`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-mapviewoffile3) can map into one.

[^alpha]: The Alpha AXP built 32-bit constants from two 16-bit halves. With 64 KiB alignment, the bottom half of a relocated address never changed. Raymond Chen [tells the story](https://devblogs.microsoft.com/oldnewthing/20031008-00/?p=42223).

Windows also never overcommits, which means every commit counts against the commit limit, and if there is not enough left, `VirtualAlloc` simply fails. In other words, running out of memory on Windows is just a checkable error.

## Linux

Linux has no reserve or commit calls at all, and everything is done with [`mmap`](https://man7.org/linux/man-pages/man2/mmap.2.html), where reserving is just a mapping that nothing can access, and committing is changing its protection so that it can be[^linux-more].

[^linux-more]: Pages are 4 KiB on x86-64, but on ARM64 the page size is chosen when the kernel is built, which is why you should ask for it with `sysconf(_SC_PAGESIZE)`. Larger pages are either [huge pages](https://docs.kernel.org/admin-guide/mm/hugetlbpage.html) from a pool set aside in advance, or [transparent huge pages](https://docs.kernel.org/admin-guide/mm/transhuge.html) that the kernel hands out by itself. The [memory map](https://docs.kernel.org/arch/x86/x86_64/mm.html) shows the 128 TiB of address space each process gets on x86-64, and on ARM64 with 48-bit addresses it is [256 TiB](https://docs.kernel.org/arch/arm64/memory.html).

```c
// Reserve 1 GiB
void *base = mmap(NULL, 1<<30,
                  PROT_NONE,
                  MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE,
                  -1, 0);

// Commit the first 64 KiB
mprotect(base, 64<<10, PROT_READ|PROT_WRITE);

// Give the memory back
mmap(base, 64<<10,
     PROT_NONE,
     MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE|MAP_FIXED,
     -1, 0);

// Give the addresses back
munmap(base, 1<<30);
```

Giving memory back on Linux is a little "odd", because `mprotect(PROT_NONE)` only takes away access to the pages, and whatever was in them stays in memory. [`madvise`](https://man7.org/linux/man-pages/man2/madvise.2.html) with `MADV_DONTNEED` does hand the pages back, but if strict overcommit accounting is turned on, Linux still counts them as committed[^mprotect]. Mapping brand new pages over the top of the range does both, which is why the decommit in the example is another `mmap`.

Luckily, releasing is the easier aspect since unlike on Windows, `munmap` can release any part of a range.

[^mprotect]: `mprotect_fixup` in [mm/mprotect.c](https://github.com/torvalds/linux/blob/master/mm/mprotect.c) only gives the charge back for anonymous memory that has never been touched, and `accountable_mapping` in [mm/vma.c](https://github.com/torvalds/linux/blob/master/mm/vma.c) only charges private writable mappings. This only matters in strict mode, because otherwise `do_mmap` in [mm/mmap.c](https://github.com/torvalds/linux/blob/master/mm/mmap.c) honours `MAP_NORESERVE` and nothing is counted at all.

Whether committing can fail at all depends on [`vm.overcommit_memory`](https://docs.kernel.org/mm/overcommit-accounting.html). By default, Linux promises more memory than it has, which means `mmap` can succeed and the failure only turns up later at a page fault. When memory and swap really do run out, the OOM killer picks a process to kill, and that process [need not be the one that faulted](https://docs.kernel.org/admin-guide/sysctl/vm.html#oom-kill-allocating-task) either. The default mode only refuses an allocation that is obviously too big, and only strict mode gives you `ENOMEM` whenever the promises would run past the limit.

## macOS

macOS has the same POSIX `mmap` as Linux (inherited from BSD), but underneath it uses [the Mach layer](https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/mach/mach_vm.defs). The big difference is that there is [no commit step](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/ManagingMemory/Articles/MemoryAlloc.html) at all[^mac-more].

[^mac-more]: Each process gets just under 128 TiB of address space, set by `MACH_VM_MAX_ADDRESS` in [`vm_param.h`](https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/mach/arm/vm_param.h), and the [linker](https://github.com/apple-oss-distributions/ld64/blob/main/src/ld/Options.cpp) leaves the bottom 4 GiB unmapped to catch null pointers. Larger pages, which macOS calls superpages, are [only available on Intel Macs](https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/vm/vm_map.c).

```c
// Reserve 1 GiB
void *base = mmap(NULL, 1<<30, PROT_NONE, MAP_PRIVATE|MAP_ANON, -1, 0);

// Usable, but nothing is charged
mprotect(base, 64<<10, PROT_READ|PROT_WRITE);

// Give the memory back
mmap(base, 64<<10, PROT_NONE, MAP_PRIVATE|MAP_ANON|MAP_FIXED, -1, 0);

// Give the addresses back
munmap(base, 1<<30);
```

Pages get memory when they are first touched and nothing is ever counted against a limit. When memory runs short, macOS compresses pages then swaps them out. When the swap is full, it starts killing processes[^jetsam].

[^jetsam]: Before it does, macOS shows its "out of application memory" dialog. [Apple's developer forums](https://developer.apple.com/forums/thread/809830) have the details.

The other thing to know is that pages on Apple silicon are 16 KiB, not 4 KiB. Apple's [advice](https://developer.apple.com/documentation/apple-silicon/addressing-architectural-differences-in-your-macos-code) is to read `vm_page_size` rather than assume, and code that hard-codes 4096 really does break things. [jemalloc's build-time page size](https://github.com/BurntSushi/ripgrep/issues/2180) is a famous case[^asahi] of this poor assumption.

[^asahi]: Asahi Linux, which runs on the same hardware with 16 KiB pages, keeps a [list of software that broke](https://asahilinux.org/docs/sw/broken-software/).

<br>
<br>
<br>
<br>

## Side-by-Side

<figure class="full-width"><picture><source media="(max-width: 840px)" srcset="/images/memory-allocation-strategies/vm14_os_calls-narrow.svg"><img src="/images/memory-allocation-strategies/vm14_os_calls.svg" alt="Reserve, commit, decommit, release on Windows, Linux and macOS"></picture><figcaption>One range through reserve, commit, use, decommit, and release, on each operating system.</figcaption></figure>

|                         | Windows                                                              | Linux                                           | macOS                                    |
|-------------------------|----------------------------------------------------------------------|-------------------------------------------------|------------------------------------------|
| Reserve                 | `VirtualAlloc` with `MEM_RESERVE`                                    | `mmap` with `PROT_NONE` and `MAP_NORESERVE`     | `mmap` with `PROT_NONE`                  |
| Commit                  | `VirtualAlloc` with `MEM_COMMIT`                                     | `mprotect`                                      | None, memory is given out on first touch |
| Decommit                | `VirtualFree` with `MEM_DECOMMIT`                                    | `mmap` with `MAP_FIXED` over the range          | `mmap` with `MAP_FIXED` over the range   |
| Release                 | `VirtualFree` with `MEM_RELEASE`, all at once (unless a placeholder) | `munmap`, any part                              | `munmap`, any part                       |
| Change access           | `VirtualProtect`                                                     | `mprotect`                                      | `mprotect`                               |
| Commit limit            | RAM plus the page files                                              | Depends on `vm.overcommit_memory`               | None                                     |
| Out of memory shows up  | When committing                                                      | At a page fault, by default                     | At a page fault                          |
| Page size               | 4 KiB                                                                | 4 KiB on x86-64, a kernel build option on ARM64 | 16 KiB on Apple silicon                  |
| Reservation granularity | 64 KiB                                                               | The page size                                   | The page size                            |
| Larger pages            | Large and huge pages, with a privilege                               | Huge pages and transparent huge pages           | Intel Macs only                          |
| User address space      | 128 TiB                                                              | 128 TiB on x86-64, 256 TiB on ARM64             | Just under 128 TiB                       |

# Conclusion

Virtual memory can be conceptualized as nested hash maps from pages to frames, which the hardware looks up for you and caches in the TLB. The real differences a programmer meets are in the operating system and mostly come down to a single policy: what it means to commit memory.

In the [next article](/article/2026/12/11/memory-allocation-strategies-008/), I will put all of this into practice with a simple portable virtual memory layer and some interesting things that can only be done with virtual memory. After that, for anyone who wants the systems-level detail, I will go into how AMD64 and ARM64 actually implement virtual memory and how they differ.

# Further Reading

* Remzi and Andrea Arpaci-Dusseau's [*Operating Systems: Three Easy Pieces*](https://pages.cs.wisc.edu/~remzi/OSTEP/), whose chapters on [paging](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-paging.pdf), [TLBs](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-tlbs.pdf), and [smaller page tables](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-smalltables.pdf) are a good general introduction.
* Ulrich Drepper's ["What Every Programmer Should Know About Memory"](https://www.akkadia.org/drepper/cpumemory.pdf), for much more on caches and the TLB.
* Linux's documentation on [overcommit accounting](https://docs.kernel.org/mm/overcommit-accounting.html), [transparent huge pages](https://docs.kernel.org/admin-guide/mm/transhuge.html), and [hugetlbpage](https://docs.kernel.org/admin-guide/mm/hugetlbpage.html).
* Microsoft's [Memory Management](https://learn.microsoft.com/en-us/windows/win32/memory/memory-management) documentation and Mark Russinovich's [Pushing the Limits of Windows: Virtual Memory](https://learn.microsoft.com/en-us/archive/blogs/markrussinovich/pushing-the-limits-of-windows-virtual-memory).
* Apple's [Addressing Architectural Differences in Your macOS Code](https://developer.apple.com/documentation/apple-silicon/addressing-architectural-differences-in-your-macos-code) and the [XNU source](https://github.com/apple-oss-distributions/xnu).
