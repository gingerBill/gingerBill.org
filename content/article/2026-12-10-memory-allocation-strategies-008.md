---
{
	"title": "Virtual Memory in Practice",
	"slug": "memory-allocation-strategies-008",
	"author": "Ginger Bill",
	"date": "2026-12-10",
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

<!-- MOCK-UP: the text is a first pass to see how the diagrams sit with prose. Every fact is from virtual-memory-facts.md; Every fact is now sourced. -->

**TL;DR:** Reserve a lot of address space, commit only what you use, and you get arenas that never move, guard pages for free, and ring buffers that never wrap.

---

In the previous article, we looked at how [virtual memory](/article/2026/12/09/memory-allocation-strategies-007/) works, including how AMD64 and ARM64 translate addresses and how Windows, Linux, and macOS expose reserving and committing memory. Now that we know how virtual memory works, how do we use it?

**Note:** The following code examples will be written in C.

# A Portable Virtual Memory Layer

Every trick in this article needs the same five operations, so the first thing to write is a thin layer over each operating system.

* `vm_reserve` reserve a range of address space, with no access and no commit charge
* `vm_commit` make part of a reserved range usable
* `vm_decommit` give the memory (and the commit charge) back, but keep the addresses
* `vm_release` give the addresses back
* `vm_protect` change the access of committed pages

```c
void *vm_reserve(size_t size) {
#if defined(_WIN32)
	return VirtualAlloc(NULL, size, MEM_RESERVE, PAGE_NOACCESS);
#else
	void *p = mmap(NULL, size, PROT_NONE, MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE, -1, 0);
	return p == MAP_FAILED ? NULL : p;
#endif
}

bool vm_commit(void *ptr, size_t size) {
#if defined(_WIN32)
	return VirtualAlloc(ptr, size, MEM_COMMIT, PAGE_READWRITE) != NULL;
#else
	return mprotect(ptr, size, PROT_READ|PROT_WRITE) == 0;
#endif
}

void vm_decommit(void *ptr, size_t size) {
#if defined(_WIN32)
	VirtualFree(ptr, size, MEM_DECOMMIT);
#else
	// Not mprotect(PROT_NONE): that keeps the commit charge
	mmap(ptr, size, PROT_NONE, MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE|MAP_FIXED, -1, 0);
#endif
}
```

<!-- TODO: vm_release, vm_protect; rounding to the page size and (on Windows) the 64 KiB granularity, queried at run time; Odin's core:mem/virtual does exactly this. -->

**Note:** Never assume the page size is 4096. Ask the operating system with [`GetSystemInfo`](https://learn.microsoft.com/en-us/windows/win32/api/sysinfoapi/ns-sysinfoapi-system_info) on Windows, `sysconf(_SC_PAGESIZE)` on Linux, or `vm_page_size` on macOS.[^page-size]

[^page-size]: Apple's [porting guide](https://developer.apple.com/documentation/apple-silicon/addressing-architectural-differences-in-your-macos-code) says exactly this, and Asahi Linux's [list of broken software](https://asahilinux.org/docs/sw/broken-software/) shows what happens otherwise.

# A Growing Arena That Never Moves

In the [arena allocator](/article/2019/02/08/memory-allocation-strategies-002/) article, the arena had a fixed backing buffer. With virtual memory, the backing buffer can be as large as you like, because reserving costs only address space. Commit a chunk at a time as the offset grows, and the arena grows *in place*, so every pointer into it stays valid forever.

![A virtual memory arena grows in place, whereas a reallocated buffer moves](/images/memory-allocation-strategies/vm15_arena_growth.svg#center)

```c
typedef struct VM_Arena VM_Arena;
struct VM_Arena {
	unsigned char *base;
	size_t reserved;
	size_t committed;
	size_t offset;
};

void *vm_arena_alloc(VM_Arena *a, size_t size, size_t align) {
	size_t offset = align_forward(a->offset, align);
	size_t end = offset + size;
	if (end > a->committed) {
		size_t new_committed = align_forward(end, COMMIT_CHUNK);
		if (new_committed > a->reserved || !vm_commit(a->base + a->committed, new_committed - a->committed)) {
			return NULL;
		}
		a->committed = new_committed;
	}
	a->offset = end;
	return a->base + offset;
}
```

<!-- TODO: reset (decommit or keep), why commit in chunks (syscall cost, and on Windows the commit limit), contrast with a realloc-based dynamic array. -->

# Growable Arrays With Stable Addresses

<!-- TODO: the same idea for a single dynamic array: reserve the maximum, commit as it grows; elements never move, so pointers into it stay valid. -->

# Guard Pages

Since pages can be made inaccessible, an allocation can be placed so that it ends exactly at a page boundary, with an inaccessible page after it. The first byte written past the end faults, at the instruction that did it, rather than corrupting something which crashes much later.

![A guard page catches an overrun at the faulting instruction](/images/memory-allocation-strategies/vm16_guard_page.svg#center)

The guard page costs a page of address space but never any RAM, because it is never committed. This is how [thread stacks grow](https://learn.microsoft.com/en-us/windows/win32/procthread/thread-stack-size) on Windows (with [`PAGE_GUARD`](https://learn.microsoft.com/en-us/windows/win32/memory/creating-guard-pages), a one-shot fault)[^stack-guard] and how debugging allocators catch overruns.

[^stack-guard]: Raymond Chen takes [a closer look at the stack guard page](https://devblogs.microsoft.com/oldnewthing/20220203-00/?p=106215), including why the pages it leaves behind are never decommitted.

# The Double-Mapped Ring Buffer

A ring buffer is normally full of code to handle the wrap at the end. But if the same physical pages are mapped twice, back to back, a read or write that runs off the end of the first view simply lands in the second view, which is the start of the buffer.[^magic]

[^magic]: Fabian Giesen calls it [the magic ring buffer](https://fgiesen.wordpress.com/2012/07/21/the-magic-ring-buffer/).

![A ring buffer mapped twice in a row](/images/memory-allocation-strategies/vm17_ring_buffer.svg#center)

Each operating system does it differently.

* **Windows.** Reserve a placeholder of twice the size with `VirtualAlloc2`, split it in two, and map a pagefile-backed section into both halves with `MapViewOfFile3`. The Microsoft documentation has [the full example](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc2).
* **Linux.** Create a memory file with [`memfd_create`](https://man7.org/linux/man-pages/man2/memfd_create.2.html), size it with `ftruncate`, reserve twice the size, and [`mmap`](https://man7.org/linux/man-pages/man2/mmap.2.html) the file `MAP_SHARED|MAP_FIXED` at both halves. There is a [good write-up](https://lo.calho.st/posts/black-magic-buffer/) of exactly this.
* **macOS.** Allocate the buffer, then `mach_vm_remap` it onto the second half with `VM_FLAGS_FIXED|VM_FLAGS_OVERWRITE`. Mike Ash [walks through it](https://www.mikeash.com/pyblog/friday-qa-2012-02-03-ring-buffers-and-mirrored-memory-part-i.html).

<!-- TODO: the Linux code in full; the size must be a multiple of the page size (the 64 KiB granularity on Windows). -->

# Sparse Data Structures

<!-- TODO: a huge sparse array or hash table that only commits the pages touched. -->

# Costs and Pitfalls

* **Faults cost.** Every first touch of a page is a page fault. If you know you will use the memory, pre-fault it ([`MAP_POPULATE`](https://man7.org/linux/man-pages/man2/mmap.2.html) on Linux, or just touch it). [`PrefetchVirtualMemory`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-prefetchvirtualmemory) on Windows reads pages in, but does not add them to the working set.
* **TLB misses.** A large working set with 4 KiB pages can spend a lot of time walking page tables. Huge pages help ([Linux](https://docs.kernel.org/admin-guide/mm/transhuge.html), [Windows](https://learn.microsoft.com/en-us/windows/win32/memory/large-page-support)).
* **The real limits are commit and page tables**, not address space.
* **Overcommit hides failure.** On Linux, a [successful `mmap` is not a promise](https://docs.kernel.org/mm/overcommit-accounting.html). The failure appears later, at a page fault, possibly in another process.

# Conclusion

Virtual memory lets us separate *where* memory is from *whether* it exists. Reserve a lot, commit what you use, and you get arenas that never move, overruns that fault where they happen, and ring buffers that never wrap.

<!-- TODO: what next in the series, if anything. -->
