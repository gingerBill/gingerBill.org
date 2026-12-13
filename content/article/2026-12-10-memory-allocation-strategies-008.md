---
{
	"title": "Virtual Memory in Practice",
	"slug": "memory-allocation-strategies-008",
	"author": "Ginger Bill",
	"date": "2026-12-11",
	"series": [
		"Memory Allocation Strategies"
	],
	"part": 8,
	"categories": [
		"memory allocation theory"
	],
	"tags": [
		"memory allocation theory odin c"
	],
	"tables": "ruled",
	"image": "/images/memory-allocation-strategies-008.jpg"
}
---

In the previous article, we looked at how [virtual memory](/article/2026/12/11/memory-allocation-strategies-007/) works, including how the hardware translates addresses, and how the operating system exposes reserving and committing memory. Now that we know how virtual memory works, how do we use it?

Even if it should be obvious by now, every byte that a program gets from the operating system comes through virtual memory. In fact, every byte a program can address is virtual memory. This means that everything is built on top of these constructs, including something like `malloc`[^malloc]. 

Every allocator or data structure in this series so far has been sitting on top of these same calls, and in this article we will use them directly. Just because you know what virtual memory is and how it works does not mean you know of the "tricks" that emerge from its properties. These tricks come either from being taught them (like I am trying to do in this article) or from creative experimentation.

[^malloc]: On Linux, glibc's [`malloc`](https://man7.org/linux/man-pages/man3/malloc.3.html) grows its heap with `sbrk`, and anything larger than `MMAP_THRESHOLD` (128 KiB by default, which glibc raises as the program runs) gets its own anonymous mapping from `mmap`.

**Note:** The following code examples will be written in C[^not-odin].

[^not-odin]: I am not writing the examples in Odin because C is the lingua franca still, and Odin has so many of these aspects built into its core library already.

# A Portable Virtual Memory Layer

Most of the tricks in this article need the same five operations, so the first thing to write is a thin layer over each operating system[^odin-virtual]. These are not necessarily the best wrappers I would actually recommend using, but they do give a good enough approximation for this educational series.

[^odin-virtual]: Odin's [`core:mem/virtual`](https://github.com/odin-lang/Odin/tree/master/core/mem/virtual) has the same five operations with the rounding built-in.

* `vm_reserve`  reserve a range of address space with no access and no commit charge
* `vm_commit`   make part of a reserved range usable
* `vm_decommit` give the memory (and the commit charge) back but keep the addresses
* `vm_release`  give the addresses back
* `vm_protect`  change the access of committed pages

```c
void *vm_reserve(size_t size) {
#if defined(_WIN32)
	return VirtualAlloc(NULL, size, MEM_RESERVE, PAGE_NOACCESS);
#else
	void *p = mmap(NULL, size, 
	               PROT_NONE, MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE, 
	               -1, 0);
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
	// Not mprotect(PROT_NONE): that keeps the pages and the commit charge
	mmap(ptr, size, 
	     PROT_NONE, MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE|MAP_FIXED, 
	     -1, 0);
#endif
}

bool vm_release(void *ptr, size_t size) {
#if defined(_WIN32)
	// Windows always releases the whole reservation, and wants a size of 0
	(void)size;
	return VirtualFree(ptr, 0, MEM_RELEASE) != 0;
#else
	return munmap(ptr, size) == 0;
#endif
}

enum VM_Access {
	VM_Access_None,
	VM_Access_Read,
	VM_Access_Read_Write,
};
typedef enum VM_Access VM_Access;

bool vm_protect(void *ptr, size_t size, VM_Access access) {
#if defined(_WIN32)
	DWORD protect = PAGE_NOACCESS, old_protect;
	if (access == VM_Access_Read)       { protect = PAGE_READONLY;  }
	if (access == VM_Access_Read_Write) { protect = PAGE_READWRITE; }
	return VirtualProtect(ptr, size, protect, &old_protect) != 0;
#else
	int prot = PROT_NONE;
	if (access == VM_Access_Read)       { prot = PROT_READ;            }
	if (access == VM_Access_Read_Write) { prot = PROT_READ|PROT_WRITE; }
	return mprotect(ptr, size, prot) == 0;
#endif
}
```

Every one of these calls works on whole pages, meaning a range that only covers part of a page is widened to cover all of it[^whole-pages]. Rounding sizes up to the page size yourself is better, because then the code calling them knows exactly how much memory it really has.

[^whole-pages]: [`VirtualAlloc`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc) commits every page containing a byte of the range, and [`mprotect`](https://man7.org/linux/man-pages/man2/mprotect.2.html) and [`munmap`](https://man7.org/linux/man-pages/man2/munmap.2.html) act on every page containing any part of it, although both want the address itself to be on a page boundary.

A reservation on Windows also always starts on a 64 KiB boundary (the *allocation granularity*), which is not the same as the page size. Both are worth asking the operating system for once at startup, and the page size in particular should never be assumed to be 4096[^page-size]. [`GetSystemInfo`](https://learn.microsoft.com/en-us/windows/win32/api/sysinfoapi/ns-sysinfoapi-system_info) gives both on Windows, and `sysconf(_SC_PAGESIZE)` gives the page size on Linux and macOS (where `vm_page_size` works too).

[^page-size]: Apple's [porting guide](https://developer.apple.com/documentation/apple-silicon/addressing-architectural-differences-in-your-macos-code) says exactly this, and Asahi Linux's [list of broken software](https://asahilinux.org/docs/sw/broken-software/) shows what happens otherwise.

```c
typedef struct VM_Info VM_Info;
struct VM_Info {
	size_t page_size;   // the unit of commit, decommit, and protect
	size_t granularity; // where a reservation can start
};

VM_Info vm_info(void) {
	VM_Info info = {0};
#if defined(_WIN32)
	SYSTEM_INFO si;
	GetSystemInfo(&si);
	info.page_size   = si.dwPageSize;
	info.granularity = si.dwAllocationGranularity;
#else
	info.page_size   = (size_t)sysconf(_SC_PAGESIZE);
	info.granularity = info.page_size;
#endif
	return info;
}

size_t vm_round_up(size_t size, size_t page_size) {
	return (size + page_size-1) & ~(page_size-1); // page sizes are powers of two
}
```

# A Growing Arena That Never Moves

In the [arena allocator](/article/2019/02/08/memory-allocation-strategies-002/) article, the arena had a fixed backing buffer. With virtual memory, the backing buffer can be as large as you like because reserving only costs address space. The idea here is to commit a chunk at a time as the offset grows with the arena growing *in place*.

![A virtual memory arena grows in place, whereas a reallocated buffer moves](/images/memory-allocation-strategies/vm15_arena_growth.svg#center)

```c
// 1 MiB, a power of two and a multiple of the page size
#define COMMIT_CHUNK (1<<20) 

typedef struct VM_Arena VM_Arena;
struct VM_Arena {
	unsigned char *base;
	size_t reserved;
	size_t committed;
	size_t offset;
};

// reserve_size should be a multiple of COMMIT_CHUNK
bool vm_arena_init(VM_Arena *a, size_t reserve_size) {
	a->base = vm_reserve(reserve_size);
	if (a->base == NULL) {
		return false;
	}
	a->reserved  = reserve_size;
	a->committed = 0;
	a->offset    = 0;
	return true;
}

void *vm_arena_alloc(VM_Arena *a, size_t size, size_t align) {
	size_t offset = align_forward(a->offset, align);
	size_t end = offset + size;
	if (end > a->committed) {
		size_t new_committed = align_forward(end, COMMIT_CHUNK);
		if (new_committed > a->reserved) {
			return NULL;
		} 
		if (!vm_commit(a->base + a->committed, new_committed - a->committed)) {
			return NULL;
		}
		a->committed = new_committed;
	}
	a->offset = end;
	return a->base + offset;
}
```

Committing in chunks, rather than exactly what each allocation needs, keeps the number of system calls down, because every commit is a call into the operating system and an arena is meant to make allocating almost free. But if you committed the whole reservation at once, that would be going too far in the other direction. On Windows, every committed byte counts against the commit limit even if it is never touched, and a reservation of many gigabytes might not fit the remaining memory. Linux does not "charge" for it because the reservation was made with `MAP_NORESERVE` (unless strict overcommit mode is on). A chunk of something like 1 MiB is a bit of a middle ground, where the system calls are rare and the commit charge never does too much compared to what the arena has actually used.

On Windows, Linux, and macOS, committing does not use any physical memory by itself either, because pages only get frames when they are first touched[^commit-ram]. On those systems, a larger chunk costs commit charge rather than RAM.

[^commit-ram]: Microsoft says that committed pages ["do not consume any physical storage until they are first accessed"](https://learn.microsoft.com/en-us/windows/win32/memory/reserving-and-committing-memory). [Large pages](https://learn.microsoft.com/en-us/windows/win32/memory/large-page-support) are the exception, because they are always resident in physical memory, and other operating systems may back committed memory straight away.

Unlike a buffer made with `realloc`, the arena never moves since its memory stays at the same addresses for entire lifetime of that reservation. Growing only ever adds committed pages after the preexisting ones.

## Resetting the Arena

Resetting the [arena](/article/2019/02/08/memory-allocation-strategies-002/) from the earlier article only set its offset back to zero, and this leaves everything that was written to it in committed memory. If the arena was used for one large burst of work, decommitting the pages gives that memory back to the operating system and thus keeps the program's physical memory usage down.

A nice side effect of doing this is that pages that are committed again come back filled with zeros (because of security reasons), without the program ever need to call `memset`.

```c
// Give the memory back but keep the reservation.
// The pages read as zero the next time they are committed.
void vm_arena_release_all(VM_Arena *a) {
	vm_decommit(a->base, a->committed);
	a->committed = 0;
	a->offset    = 0;
}
```

The zeros are only guaranteed when the pages really are *decommitted*, because Windows promises that newly committed memory reads as zero. On Linux and macOS the portable layer's `vm_decommit` replaces the range with a fresh anonymous mapping that reads as zero too. 

The cheaper calls do not necessarily agree with each other as they only tell the operating system that the contents are no longer needed[^reset]. On Linux, `MADV_DONTNEED` makes private anonymous pages read as zero afterwards, but on macOS the same call is only a hint and the old data may still be there. On Windows, `MEM_RESET` explicitly does not zero anything. These calls are worth knowing about but not for getting zeros.

[^reset]: Microsoft's [`VirtualAlloc`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc) page says that `MEM_RESET` does not guarantee zeros, and that the way to get them is to decommit and recommit. Linux's behaviour is in the [`madvise`](https://man7.org/linux/man-pages/man2/madvise.2.html) man page. On macOS, [`vm_map.c`](https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/vm/vm_map.c) turns `MADV_DONTNEED` into a request to deactivate the pages, not to discard them.

## Trying to Make the Zero Value Useful

Getting zeros from the operating system is extremely useful when zero already means something. The operating system always has to hand out fresh pages as zeros as a security measure, because otherwise a program could read whatever another program had left behind in them. The zeroing is technically not free for the operating system, but because it has to do that regardless, for the program it really is a "free" operation (meaning no need to call `memset`). 

If a data structure is designed so that all zeros is a valid and useful default[^nil], then freshly committed memory is ready to use as it is with no explicit initialization needed at all. Casey Muratori jokingly calls this *Zero Is Initialization* (ZII) in [Handmade Hero](https://www.youtube.com/watch?v=lzdKgeovBN0&t=1684s), as a jab at C++'s RAII[^zii]. I prefer to say *try to make the zero value useful*[^go-zero] even if it is more wordy to say because the name ZII leads some people to argue that since they cannot do it in one case, the whole idea must be bad and stupid. I have had to repeatedly state that it is an *aim* and not a *strict rule*, and when zero cannot be made useful for some type, nothing is lost by initializing that one manually. 

Both Go and Odin are built around this same idea of trying to make the zero value useful where every variable starts as [its zero value](https://go.dev/ref/spec#The_zero_value) unless it is given another. Odin is even more explicit about it because leaving a variable uninitialized has to be explicitly asked for with [`---`](https://odin-lang.org/docs/overview/#zero-values). 

As this is really a philosophy of how to design data structures rather than a memory allocation strategy, it probably deserves its own article.

[^nil]: The usual objection is that a zero pointer (`NULL` or `nil`) is not useful, but that is a matter of perspective, which I go into in [Mitigating the Billion Dollar Mistake](/article/2026/01/11/mitigating-the-billion-dollar-mistake/).

[^zii]: On [day 341](https://guide.handmadehero.org/code/day341/), *Dynamically Growing Arenas*, he leaves it as a note in the code, "RAII = bad :( ZII = good :)".

[^go-zero]: Which is also one of Rob Pike's [Go Proverbs](https://go-proverbs.github.io/), "Make the zero value useful".

# Fixed Addresses in Development Builds

Normally it does not matter where a reservation like the arena's ends up, nut in a development build, choosing the address yourself allows for some very useful tricks. If all of a program's state lives in one reserved block at the same address for every run, then every pointer inside that block points to the same things each time for each run.

```c
// Reserve at exactly this address, or fail
void *vm_reserve_at(void *address, size_t size) {
#if defined(_WIN32)
	return VirtualAlloc(address, size, MEM_RESERVE, PAGE_NOACCESS);
#else
	int flags = MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE;
	#if defined(MAP_FIXED_NOREPLACE)
		flags |= MAP_FIXED_NOREPLACE;
	#endif
	void *p = mmap(address, size, PROT_NONE, flags, -1, 0);
	if (p == MAP_FAILED) {
		return NULL;
	}
	if (p != address) { // the address was only taken as a hint
		munmap(p, size);
		return NULL;
	}
	return p;
#endif
}
```

Saving the whole state of the program is then just writing the block to disk, and restoring it is just reading it back to the same address, with no serialization code at all, because the pointers inside it are still valid. That only holds for pointers into the block itself, though. Anything that refers to something outside it, such as a file handle or a function pointer into code that may since have been reloaded, has to be set up again after a restore.

It also pairs well with reloading code while the program is running because the code lives in a library that is rebuilt and reloaded while the state remains in the same virtual address locations.

Casey Muratori's [*Handmade Hero*](https://handmadehero.org/) does exactly this, where in development builds the game's memory is reserved at 2 TiB, which he explains in [day 14](https://www.youtube.com/watch?v=tcENxzeTjbI&t=4477). In [day 23](https://www.youtube.com/watch?v=xrUSrVvB21c&t=2547), he then builds *looped live code editing* on top of it. The game's state can then be snapshotted along with a few seconds of input, allowing it to be replayed over and over while the code is being changed and reloaded underneath it[^hmh]. This is an extremely useful kind of debugging process that many people do not even realize is possible, even if they know that virtual memory and DLLs/shared-objects exist.

[^hmh]: The episode guide has every step with timestamps, for [day 14](https://guide.handmadehero.org/code/day014/) and [day 23](https://guide.handmadehero.org/code/day023/).

It should only be used for development builds because a fixed address works against address-space layout randomization (ASLR). ASLR exists to make it harder for an attacker to know where things are, and thus exploit a program. Nothing guarantees that the address is free on someone else's machine either but if it is taken, the reservation simply fails[^fixed]. In a release build, you really should just let the operating system choose (do not try to be "clever").

[^fixed]: On Windows, [`VirtualAlloc`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc) rounds the address down to the allocation granularity. On Linux, [`MAP_FIXED_NOREPLACE`](https://man7.org/linux/man-pages/man2/mmap.2.html) (since 4.17) fails rather than replacing a mapping that is already there. Older kernels take the address only as a hint, which is why the code checks the result.

# Stable Addresses for Arrays and Pools

A dynamic array built on `realloc` may have to move its elements whenever it outgrows its backing buffer, meaning every pointer referring to it becomes invalid on resize. With virtual memory, the array can reserve enough address space for the largest it could ever be and commit on the fly whenever more capacity is required. Since the elements never need to (nor can) move, any pointer to an element stays valid for as long as the array exists. Reserving gigabytes for an array that only ever holds a few kilobytes costs nothing other than address space, and a 64-bit machine has plenty of that[^not-recommend-wasting]. In fact, a good way to understand this dynamic array is as the arena from before, but one which only ever holds a single type.

[^not-recommend-wasting]: Not that I recommend wasting that much. If this approach makes sense for an array, you probably know its upper bound too, and the reservation only needs to be that big.

The same idea works for a [pool](/article/2019/02/16/memory-allocation-strategies-004/), where if every slot lives at a fixed place in one reserved range, then a slot never moves and a *handle* to it can simply be its index. Pairing the index with a generation count (it goes up every time the slot is reused) catches a handle to something that has since been freed (I highly recommend André Weißflog's article [*Handles are the better pointers*](https://floooh.github.io/2018/06/17/handles-vs-pointers.html) on this approach). Handles like these stay valid however large the pool grows, and they are often smaller than a pointer too. If the pool spans many pages, any page whose slots are all free can also be decommitted and given back to the operating system, without giving up the reserved range. 

Virtual memory is not the only way to get stable addresses though. An *exponential array* (XAR) keeps a small fixed array of pointers to chunks, where each chunk is as large as all of the chunks before it put together. Growing only ever allocates a new chunk so nothing moves around in the array. Finding the chunk of memory that holds an element within a XAR  only require a couple of bit operations rather than a linear search. And since it does not need to reserve anything upfront, it is a good fit for many problems when there are many arrays or when reserving huge ranges is not an option[^xar].

[^xar]: The [survey of dynamic array structures](https://azmr.uk/dyn/) compares the Xar with the alternatives, including an array backed by its own arena. Odin has an implementation in [`core:container/xar`](https://github.com/odin-lang/Odin/tree/master/core/container/xar), and its [`core:container/handle_map`](https://github.com/odin-lang/Odin/tree/master/core/container/handle_map) builds handles with generation counts on top of it.

# Sparse Data Structures

A table indexed directly by an ID (e.g. an integer index of some sort) is about the simplest data structure there is, but normally the table needs to be as big as the largest possible ID. With virtual memory, the table can be reserved for every possible ID and only the pages that hold live entries ever get committed memory. A 32-bit ID with 8-byte entries needs 32 GiB of address space, and on a 64-bit machine that costs *virtually* nothing to reserve, and looking up an entry is just `table[id]` with no need for hashing, probing, nor resizing.

How those pages get their memory depends on the operating system:

* On Linux and macOS the whole table can be committed in one go, and the first write to each page is what gives it memory[^strict]. Reading a page that was never written to costs nothing again because Linux maps it to a single shared page of zeros[^zero-page]. 
* On Windows, committing the whole table would unfortunately require all 32 GiB to be committed the first time it is needed. So you require a "bitmap" with one bit per page (1 MiB for the whole table) keeping track of which pages are committed, and then reads have to check against this too because reading an uncommitted page causes a fault.

![A sparse table only commits the pages that hold entries](/images/memory-allocation-strategies/vm18_sparse_table.svg#center)

This approach only pays off when the IDs that are in use are situated close together, which rules out the obvious idea of building a hash table on top of this. A good hash function spreads its keys evenly over every page of the table (e.g. a few thousand entries end up touching a few thousand different pages and committing nearly all of them). This just means sparse tables work best for things that cluster[^one-size-fits-all], such as handles given out in order or the parts of a large world in a game that are actually loaded. 

[^one-size-fits-all]: As you can guess, different data structures are better for different purposes and nothing is ever a one-size-fits-all.

[^strict]: Linux charges none of it to the commit limit because the reservation was made with `MAP_NORESERVE`, but in strict mode that flag is [ignored](https://docs.kernel.org/mm/overcommit-accounting.html) and the whole table counts.

[^zero-page]: The kernel calls it the [zero page](https://github.com/torvalds/linux/blob/master/mm/memory.c), and the first write to the page replaces it with a page of its own.

```c
// Commit each page of the table the first time it is written (required on Windows)
typedef uint64_t Entry;

// Room for every 32-bit ID
#define TABLE_SIZE (sizeof(Entry) << 32) 

static Entry    *table;     // reserved, never committed all at once
static uint64_t *committed; // one bit per page of the table
static size_t    page_size;

bool table_init(void) {
	page_size = vm_info().page_size;
	table     = vm_reserve(TABLE_SIZE);
	if (table == NULL) {
		return false;
	}
	// The bitmap comes from the operating system too, and fresh pages
	// are zero, which means no page starts out marked as committed
	size_t bitmap_size = TABLE_SIZE / page_size / 8;
	committed = vm_reserve(bitmap_size);
	if (committed == NULL) {
		goto failure;
	}
	if (!vm_commit(committed, bitmap_size)) {
		vm_release(committed, bitmap_size);
		goto failure;
	}
	return true;
failure:
	vm_release(table, TABLE_SIZE);
	return false;
}

bool table_set(uint32_t id, Entry entry) {
	size_t page = ((size_t)id * sizeof(Entry)) / page_size;
	uint64_t bit = 1ull << (page % 64);
	if ((committed[page / 64] & bit) == 0) {
		if (!vm_commit((char *)table + page*page_size, page_size)) {
			return false;
		}
		committed[page / 64] |= bit;
	}
	table[id] = entry;
	return true;
}

Entry table_get(uint32_t id) {
	size_t page = ((size_t)id * sizeof(Entry)) / page_size;
	if ((committed[page / 64] & (1ull << (page % 64))) == 0) {
		return 0; // never written (reading it would fault)
	}
	return table[id];
}
```

# Guard Pages

Since pages can be made inaccessible, an allocation can be placed so that it ends exactly at a page boundary with an inaccessible page after it. The first byte written past the end faults (at the instruction that did it) rather than corrupting something which crashes much later.

![A guard page catches an overrun at the faulting instruction](/images/memory-allocation-strategies/vm16_guard_page.svg#center)

```c
void *guard_alloc(size_t size, size_t page_size) {
	size_t data_size = vm_round_up(size, page_size);
	unsigned char *base = vm_reserve(data_size + page_size);
	if (base == NULL) {
		return NULL;
	}
	
	if (!vm_commit(base, data_size)) {
		vm_release(base, data_size + page_size);
		return NULL;
	}
	return base + data_size - size;
}

void guard_free(void *ptr, size_t size, size_t page_size) {
	size_t data_size = vm_round_up(size, page_size);
	unsigned char *base = (unsigned char *)ptr + size - data_size;
	vm_release(base, data_size + page_size);
}
```

The guard page costs a page of address space but never any RAM, because it is never committed, and this is how debugging allocators catch overruns. Windows uses a related idea to [grow thread stacks](https://learn.microsoft.com/en-us/windows/win32/procthread/thread-stack-size), except that its guard page is committed and marked with [`PAGE_GUARD`](https://learn.microsoft.com/en-us/windows/win32/memory/creating-guard-pages), which faults only once and then lets the stack grow into it[^stack-guard].

[^stack-guard]: Raymond Chen takes [a closer look at the stack guard page](https://devblogs.microsoft.com/oldnewthing/20220203-00/?p=106215), including why the pages it leaves behind are never decommitted.

Placing the allocation right at the end of its pages means its start is only as aligned as its size allows. Debugging allocators usually round the size up to the alignment they need, and accept that an overrun into those few bytes of padding is not caught by the guard page.

# Memory-Mapped Files

Most of the memory so far has been *anonymous*, which means its pages start out as zeros and are written to the page file if they ever need to leave RAM. Virtual memory can also be backed by a file. Mapping a file puts its contents into the virtual address space and reading the memory reads the file without a single call to `read`.

```c
// Map a whole file for reading. Returns NULL on failure.
void const *map_file(char const *path, size_t *size) {
#if defined(_WIN32)
	HANDLE file = CreateFileA(path, GENERIC_READ, FILE_SHARE_READ, 
	                          NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
	if (file == INVALID_HANDLE_VALUE) {
		return NULL;
	}

	LARGE_INTEGER file_size = {0};
	if (!GetFileSizeEx(file, &file_size)) {
		CloseHandle(file);
		return NULL;
	}
	HANDLE mapping = CreateFileMappingA(file, NULL, PAGE_READONLY, 0, 0, NULL);
	if (mapping == NULL) {
		CloseHandle(file);
		return NULL;
	}
	void *p = MapViewOfFile(mapping, FILE_MAP_READ, 0, 0, 0);
	CloseHandle(mapping); // the view keeps the mapping alive
	CloseHandle(file);
	if (p == NULL) {
		return NULL;
	}
	*size = (size_t)file_size.QuadPart;
	return p;
#else
	int fd = open(path, O_RDONLY);
	if (fd < 0) {
		return NULL;
	}

	struct stat st;
	if (fstat(fd, &st) != 0) {
		close(fd);
		return NULL;
	}
	void *p = mmap(NULL, (size_t)st.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
	close(fd); // closing the file does not unmap it
	if (p == MAP_FAILED) {
		return NULL;
	}
	*size = (size_t)st.st_size;
	return p;
#endif
}

```

Mapping the file only sets up the range and nothing yet is read. The first touch of each page is a page fault and the operating system then fills the frame from the file (often straight from the file cache it already keeps in memory). A page that has not been written to never needs saving anywhere, which means the operating system can drop it whenever memory is short and read it back from the file later. This means that the file itself is the backing store which is why mapping a file as read-only costs no commit charge[^file-commit].

[^file-commit]: Microsoft's [File Mapping](https://learn.microsoft.com/en-us/windows/win32/memory/file-mapping) overview describes the file as the backing store. Linux's [overcommit accounting](https://docs.kernel.org/mm/overcommit-accounting.html) gives shared and read-only file mappings a cost of zero, because "the file is the map not swap".

A writable mapping is either *shared*, which writes its changes back to the file for every process mapping it to see, or *private*. A *private* mapping is copy-on-write, which means the first write to a page gives the process its own copy of it and the file never changes[^map-kinds].

[^map-kinds]: These are `MAP_SHARED` and `MAP_PRIVATE` in [`mmap`](https://man7.org/linux/man-pages/man2/mmap.2.html), and `FILE_MAP_WRITE` and `FILE_MAP_COPY` in [`MapViewOfFile`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-mapviewoffile). When shared changes reach the disk is up to the operating system, unless forced with [`msync`](https://man7.org/linux/man-pages/man2/msync.2.html). A mapping must also start at a multiple of the page size into the file, or of the 64 KiB allocation granularity on Windows.

A mapped file can end up at a different address every time it is mapped. Data inside it should therefore refer to other data with offsets from the start of the file rather than with pointers, which is advice Microsoft's own documentation gives too[^offsets]. An asset file laid out this way can be used directly after mapping it with no need for a loading step.

[^offsets]: The [`MapViewOfFile`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-mapviewoffile) page says "Do not store pointers in the memory mapped file; store offsets".

There is a catch with mapping a file, in that its errors stop coming back as return values the program can check programmatically. A call to `read` reports a disk error returning an error code, and a file that another process has truncated with a short read. With a mapped file there is unfortunately no call that returns anything of use, and it is the instruction that touched the page that faults instead, with a `SIGBUS` on Linux for a page past the end of the file, or an `EXCEPTION_IN_PAGE_ERROR` on Windows for a page that could not be read in[^map-errors].

[^map-errors]: The [`mmap`](https://man7.org/linux/man-pages/man2/mmap.2.html) man page lists `SIGBUS` for an access beyond the end of the mapped file, and the [`MapViewOfFile`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-mapviewoffile) page recommends structured exception handling around any access to a mapped file.

# Shared Memory Between Processes

Every process has its own page tables but nothing says that the page tables of two processes have to point at different frames. If they both point at the same frames, then whatever one process writes is immediately visible to the other, without copying anything and without a system call for every message. That is pretty much all shared memory is and it is about the fastest way there is for two processes to pass data between each other.

![Two processes map the same frames at different addresses](/images/memory-allocation-strategies/vm19_shared_memory.svg#center)

The thing both processes map can be a file, but it does not have to be: 

* On Windows, this is achieved with a named section made with `CreateFileMapping` (passing `INVALID_HANDLE_VALUE` instead of a file handle), which then the other process then opens by name with `OpenFileMapping`[^win-shm]. 
* On Linux and macOS, a POSIX shared memory object from [`shm_open`](https://man7.org/linux/man-pages/man3/shm_open.3.html) is used, which is sized with `ftruncate` and then mapped with `MAP_SHARED` in each process.

[^win-shm]: Microsoft's [Sharing Files and Memory](https://learn.microsoft.com/en-us/windows/win32/memory/sharing-files-and-memory) has the details, and [Creating Named Shared Memory](https://learn.microsoft.com/en-us/windows/win32/memory/creating-named-shared-memory) has a full example.

Each process may get the object at a different address, which means the pointers inside it are just as meaningless as they are in a mapped file, and offsets are the way to go again. Sharing the memory does not coordinate the two processes in any way either, which means they still need some sort of synchronization (even if it is just atomics) for anything they both write to.

# The Double-Mapped Ring Buffer

A ring buffer is normally full of code to handle the wrap at the end, but if the same physical pages are mapped twice (back-to-back), a read or write that runs off the end of the first view simply lands in the second view, which is the start of the buffer[^magic].

[^magic]: Fabian Giesen calls it [the magic ring buffer](https://fgiesen.wordpress.com/2012/07/21/the-magic-ring-buffer/).

![A ring buffer mapped twice in a row](/images/memory-allocation-strategies/vm17_ring_buffer.svg#center)

The memory has to be something that can be mapped more than once, which means the same kind of object as shared memory. On Linux and macOS, that is a `shm_open` object[^ring-posix] mapped with `MAP_SHARED|MAP_FIXED` over each half of a reservation twice the size of the buffer. The size has to be a multiple of the page size because each view has to start on a page boundary.

[^ring-posix]: André Leite's [write-up](https://andreleite.com/posts/2025/nstl/virtual-memory-ring-buffer/) uses the same `shm_open` approach on macOS. On Linux, `shm_open` may also need linking with `-lrt`, according to its man page.

```c
#include <fcntl.h>
#include <stdio.h>
#include <sys/mman.h>
#include <unistd.h>

// Map the same memory twice, back to back, and return the start of the first view.
// The size must be a multiple of the page size.
unsigned char *ring_buffer_create(size_t size) {
	// A shared memory object needs a unique name, but the name is removed
	// straight away, which leaves only the file descriptor
	static unsigned counter = 0;
	char name[32];
	snprintf(name, sizeof(name), "/ring_%ld_%u", (long)getpid(), counter++);
	int fd = shm_open(name, O_RDWR|O_CREAT|O_EXCL, 0600);
	if (fd < 0) {
		return NULL;
	}
	shm_unlink(name);

	if (ftruncate(fd, (off_t)size) != 0) {
		goto close_file;
	}

	// Reserve twice the size first, which keeps the two views next to each other
	unsigned char *base = vm_reserve(2*size);
	if (base == NULL) {
		goto close_file;
	}

	// Then map the same memory over each half of the reservation
	if (mmap(base, size, 
	         PROT_READ|PROT_WRITE, MAP_SHARED|MAP_FIXED, 
	         fd, 0) == MAP_FAILED) {
		goto release_reservation;
	}
	if (mmap(base+size, size, 
	         PROT_READ|PROT_WRITE, MAP_SHARED|MAP_FIXED, 
	         fd, 0) == MAP_FAILED) {
		goto release_reservation;
	}

	close(fd); // the mappings keep the memory alive
	return base;

	// Each failure undoes everything done before it, in reverse order
release_reservation:
	vm_release(base, 2*size);
close_file:
	close(fd);
	return NULL;
}
```

With all of that in place, a read or write of up to `size` bytes can start anywhere in the first view and simply carry on into the second, without a single line of code to handle the wrap. Freeing it is just as easy because `vm_release(base, 2*size)` gets rid of both views at once.

```c
memcpy(ring + (write_pos % size), data, n); // n <= size
```

**On Windows**, the code is quite a bit longer, because Windows does not let you map anything over part of an existing reservation. Instead, you reserve a *placeholder* twice the size with `VirtualAlloc2`, split it in two, and then map a section backed by the page file into each half with `MapViewOfFile3`. Rather than repeat all of that here, I would point you at Microsoft's own documentation for [`VirtualAlloc2`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-virtualalloc2), which has a complete example of exactly this ring buffer. The one difference to keep in mind is that on Windows the size has to be a multiple of the 64 KiB allocation granularity rather than the page size[^ring-size].

Linux and macOS have other ways of doing this as well. On Linux, [`memfd_create`](https://man7.org/linux/man-pages/man2/memfd_create.2.html) gives you the same kind of object without having to come up with a name (there is a [good write-up](https://lo.calho.st/posts/black-magic-buffer/) that uses it), and macOS has its own approach with `mach_vm_remap`, which Mike Ash [walks through](https://www.mikeash.com/pyblog/friday-qa-2012-02-03-ring-buffers-and-mirrored-memory-part-i.html) in detail.

If the ring buffer is built on a *named* shared object instead, it becomes effectively a queue between two processes, only as long as they use atomics to agree on where the read and write positions are (which you should always be doing in the first place).

[^ring-size]: Microsoft's example checks the size against `dwAllocationGranularity` for this very reason, and because it uses `MapViewOfFile3`, it needs Windows 10 version 1803 or later.

# Growing Without Copying

Reserving the maximum needed memory up front (as the arena and the arrays do) is the simplest way to resize/grow, but sometimes you just do not know what the maximum needed memory is beforehand and that reservation could just run out. Normally that would mean allocating a new bigger buffer and then copying everything to it. With virtual memory, you can just move the pages instead of the bytes. The data stays exactly where it is in physical memory, and the only thing that changes are the page tables.

![Growing a mapping by moving its pages rather than copying its bytes](/images/memory-allocation-strategies/vm20_mremap.svg#center)

On Linux, this is done through [`mremap`](https://man7.org/linux/man-pages/man2/mremap.2.html) with `MREMAP_MAYMOVE`. It grows a mapping in place if there is room after it, and if there is not, it moves the whole mapping to a new range without copying anything[^mremap]. Unfortunately, Windows and macOS have no direct equivalent to `mremap`, but the same trick as the ring buffer allows you to get most of the way there. Since a section on Windows or a shared memory object on Linux and macOS can be mapped into the address space more than once, this allows you to keep where the memory lives in one, mapping it again at a new bigger range and only then unmap the old view[^section-grow]. n.b. macOS also has `mach_vm_remap`, which maps the same pages at a new address without copying them.

Either way, the buffer still has to move, so it does makes growing cheap however (unlike the arena), it does not keep addresses stable, and that is a trade-off you have to keep in mind.

[^mremap]: The man page notes that it "can be used to implement a very efficient realloc". But unfortunately this call only exists on Linux.

[^section-grow]: On Windows, the section can be created at its largest size with [`SEC_RESERVE`](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-createfilemappinga), which reserves its pages rather than committing them.

# Costs and Pitfalls

Note that none of these "tricks" are free and the first cost to understand is the page fault itself. Every first touch of a page traps into the operating system, which then has to find a frame, zero it, and fill in the page table entry. If you know the memory is going to be used, it can be faulted in ahead of time, either by asking the operating system to do it as part of the mapping or by simply touching every page yourself[^prefault].

[^prefault]: On Linux, [`MAP_POPULATE`](https://man7.org/linux/man-pages/man2/mmap.2.html) does it as part of the mapping. Windows has no such flag, which leaves touching the pages (or locking them with `VirtualLock`). Its [`PrefetchVirtualMemory`](https://learn.microsoft.com/en-us/windows/win32/api/memoryapi/nf-memoryapi-prefetchvirtualmemory) is meant for memory that has been paged out or comes from a file, not memory that has never been touched.

Another cost to consider is a large working set spread over 4 KiB pages also means a lot of TLB misses and every miss is a walk over those page tables. Huge pages do help here ([Linux](https://docs.kernel.org/admin-guide/mm/transhuge.html), [Windows](https://learn.microsoft.com/en-us/windows/win32/memory/large-page-support)) because each TLB entry then covers a lot more memory, but sometimes you do not have the choice of using a huge page.

So considering these points, the real limit is not the address space (on 64-bit systems) but rather the commit charge and the page tables themselves. Reserving terabytes is easy but every page that is actually committed needs page tables to describe it and they require physical memory of their own to express. A single page table on AMD64 covers only 2 MiB of 4 KiB pages, which means touching one byte in every 2 MiB across a huge range costs a whole 4 KiB page table for each of those bytes.

Overcommit also hides failures on Linux (as I expressed before), where a [successful `mmap` is not a promise](https://docs.kernel.org/mm/overcommit-accounting.html). When memory really does run out, the failure only turns up later at a page fault and the process the OOM killer picks might not even be the one that faulted.

# Conclusion

Virtual memory lets us separate *where* memory is from *whether* it exists, and nearly every trick in this article comes from treating those two things separately. Once you get used to reserving far more than you need and only committing what you actually use, a lot of problems that seemed to be in need "clever code", now simply go away. And because a mapping of virtual memory is only an entry into page tables, the same memory does not even have a singular virtual address.

None of these tricks require anything exotic/complicated/complex because they are all built on the same handful of calls that `malloc` has been using underneath. The only difference is that now you can use them directly to build your own custom allocation strategies for your specific problems, rather than relying on the "magic" of `malloc` et al.

In the next article, I will go into how AMD64 and ARM64 actually implement all of this, for anyone who wants the systems-level detail.
