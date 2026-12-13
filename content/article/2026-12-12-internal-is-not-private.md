---
{
	"title": "Internal Is Not Private",
	"description": "Why people keep asking a language to do what should be done by its tooling",
	"slug": "internal-is-not-private",
	"author": "Ginger Bill",
	"date": "2026-12-12",
	"categories": [
		"odin",
		"programming languages",
		"programming language theory"
	],
	"image": "/images/internal-is-not-private.jpg",
	"image_alt": "A grid of Interface and Internal against Accessible and Inaccessible, holding foo, type erasure, _foo and @(private), over Vilhelm Hammershøi's painting White Doors"
}
---

The common proposals I receive from people for Odin are usually not changes that should be in the language itself, rather they belong in the tooling or in the conventions of the ecosystem, but people ask for them as language features because they do not make a distinction between those aspects. A good example which I have been asked about numerous times, is whether it is possible to apply `@(private)` to a whole block of declarations, to minimize typing[^never-the-bottleneck] it on each declaration. The syntax people suggest is pretty much always the same:

[^never-the-bottleneck]: Typing is never the bottleneck.

```odin
// this is not valid Odin syntax
@(private) { 
	helper_a :: proc() {...}
	helper_b :: proc() {...}
}
```

If you know the syntactical constructs in Odin, the syntax does not make much sense because an attribute applies only to a *declaration* but the thing after `@(private)` here is a block *statement*. A *statement* is not a *declaration* (even if most declarations are a special case of a statement) and statements are not allowed at the file scope (only declarations are)[^foreign]. But the syntax is not the interesting part of the request and what is interesting is *why* people want it. The answer is nearly always that they want to separate the public interface of their package from its internals.

[^foreign]: A `foreign` block can take attributes such as `@(default_calling_convention="c")`, which is probably where the idea comes from. But a `foreign` block is a declaration in its own right (as is a `foreign import`), whereas a bare `{...}` block is just a statement.


## Two Different Distinctions

Most people treat "private" as if it was a single concept when in actuality it is two different distinct ones which just happen to share a keyword in most languages. The first distinction is whether something is part of the *public interface* or part of the *internals* (what the author of the library advertises and supports versus what is only there to make the advertised parts work)[^parnas]. The second distinction *accessible* or *inaccessible* (whether the compiler will actually stop you from using it).

[^parnas]: The first distinction goes back to David Parnas's ["On the Criteria To Be Used in Decomposing Systems into Modules"](https://doi.org/10.1145/361598.361623) from 1972, where each module is designed to hide from the others a design decision which is likely to change. Hiding a decision behind an interface is a different thing from a compiler refusing access to it.

In most languages with a `private` keyword (or something equivalent), that one keyword does both roles, meaning something marked `private` is both "not part of the interface" and "you cannot touch this", which also means anything which is part of the interface has to be accessible. 

Java is a good example of what happens when these mechanisms are merged together. `sun.misc.Unsafe` was never part of Java's "interface" but it had to be `public` for the rest of the JDK to use it, which means it was public to everyone else too. The ecosystem then did what ecosystems naturally do and much of it was built on top of this poor abstraction, to the point that [JEP 260](https://openjdk.org/jeps/260) had to leave it accessible when Java 9 began locking down most of the JDK's other internals. It took until Java 23 for its memory-access methods to be [deprecated for removal](https://openjdk.org/jeps/471).

Python is the mirror image of Java with no access control in the language at all. Python's only tool is the prefix of `_` and it has to say both "internal" and "please do not touch" at once[^python]. 

[^python]: [PEP 8](https://peps.python.org/pep-0008/#public-and-internal-interfaces) defines Python's public interface through documentation, `__all__`, and the `_` prefix, and it notes that no attribute is "really private in Python". The [PEP 842](https://peps.python.org/pep-0842/) proposed hiding the names a module does not export but was withdrawn in August 2026 (only 4 months ago) and the [discussion afterwards](https://discuss.python.org/t/pep-842-postmortem-how-do-we-protect-the-standard-library/108575) does show how many different roles are expected of the `_` prefix to do which kind of furthers my point on the distinctions.

Go merges the two ideas as well without the use of a keyword by exporting is done through the name itself, and a name is public only if its first letter is [upper case](https://go.dev/ref/spec#Exported_identifiers). Because both distinctions are placed into the name, a name which starts with a letter from a script with no case (such as Chinese) cannot be exported in the first place. The [Go FAQ](https://go.dev/doc/faq#unicode_identifiers) admits that the only workaround is something like `X日本語`, and that document calls it "clearly unsatisfactory".

According to Russ Cox, the [original proposal](https://github.com/golang/go/issues/5763#issuecomment-333669300) for Go was to export everything by default (which is what Odin does) and mark unexported names with a leading `_` (as Python does); the approach with names could have easily gone the other way. Unfortunately, this was rejected because they wanted exporting to always be an explicit decision, which Russ Cox justifies as a matter of large-scale software engineering[^large-scale].

[^large-scale]: Go has different goals to Odin, but I am still not sure I agree with the "large-scale" aspect. It feels like they are optimizing for the median programmer at the cost of the skilled, experienced programmer, and that is not necessarily a point regarding "large-scale".

Go's [`internal` packages](https://go.dev/doc/go1.4#internalpackages) were added later to stop people depending on code which was not meant to be used outside its own program, but they do it by restricting access, which is enforced by the compiler toolchain rather than the language.

Odin keeps the two aspects apart, with the *convention* of a leading `_` marking something as internal[^haskell] and `@(private)` making it inaccessible. They are independent of each other, as something can be internal while still being accessible, and that is what I recommend for *internals* by default.

[^haskell]: Haskell's `containers` package does the same at the module level, exposing [`Data.Map.Internal`](https://hackage.haskell.org/package/containers/docs/Data-Map-Internal.html) to anyone with a warning that the Package Versioning Policy does not apply to it.


## Ugly on Purpose

My suggestion of prefixing internals with `_` is commonly objected to as it "looks ugly", and yes, that is the point. The underscore is a [nudge](https://en.wikipedia.org/wiki/Nudge_theory) telling the reader that this is not part of the interface and that they are "on their own" if they use it inappropriately. But if the user genuinely does need those internals, they are still there and accessible, and they do not have to resort to unsafe pointer arithmetic or copying the source code to get at it like they would have to do so in C++. For anyone who only uses the interface, an internal marked with `_` costs exactly as much to the compiler as one marked `@(private)` (i.e. nothing) with the only difference showing up when the interface is not enough (which in my experience is more often than I would like).

The other objection I have been given for the `_` prefix is with regards to autocompletion, as some people do not want to see every internal procedure each time they type the name of a package or struct. But that is a problem for the autocompleter to solve and not for the language itself. Nothing is stopping an autocompleter from hiding everything which starts with `_` until you type the underscore yourself, at which point you clearly do want to see the internals.

Odin's own [package documentation](https://pkg.odin-lang.org/) works this way and does not list any declaration whose name starts with `_`. The distinction between the interface and the internals is already there and implemented in the tooling with no help from the language itself[^tooling].

[^tooling]: Some languages have hints for the tooling which do the same thing, although few people seem to know about them. Rust's [`#[doc(hidden)]`](https://doc.rust-lang.org/rustdoc/write-documentation/the-doc-attribute.html#hidden) keeps a public item out of the generated documentation, and Predrag Gruevski's post on [checking semver in the presence of `doc(hidden)` items](https://predr.ag/blog/checking-semver-for-doc-hidden-items/) draws exactly the line between being accessible and being part of the public API. C#'s [`EditorBrowsable`](https://learn.microsoft.com/dotnet/api/system.componentmodel.editorbrowsableattribute) attribute hides a public member from IntelliSense.


## When Something Really Is Private

Some time you want some declarations to be not be touchable[^invariants], and Odin provides [`@(private)`](https://odin-lang.org/docs/attributes/#privatestring) attributes along with `#+private`. Placing `#+private` at the top of a file makes every declaration in it `private` to the package; again nudges you towards gathering the truly private parts of a package into one place, which is effectively the private block people asked which already exists: it is a file.

[^invariants]: The strongest case for enforcement is protecting invariants, the things which must stay true inside a data structure. In Rust, privacy is what keeps `unsafe` code sound, and the [Rustonomicon](https://doc.rust-lang.org/nomicon/working-with-unsafe.html) calls the module boundary with privacy "the only bullet-proof way to limit the scope of unsafe code".

`@(private)` means private to the package by default because private to the file (`@(private="file")` or `#+private file` for a whole file) is rarely what you want outside of very specific cases such as the platform-specific backends of a package. And in a `#+private file` file, you can still mark individual declarations with `@(private="package")` to make them visible to the rest of the package. In a [previous article](/article/2026/05/13/aesthetic-namespacing/), I have already asked who people are trying to hide code from when they reach for file-private everywhere.

The remaining combination is something which is part of the interface but whose contents are inaccessible. This is typically solved by [type erasure](https://en.wikipedia.org/wiki/Type_erasure) rather than by a form of access control. 

For an example of type erasure, a [file descriptor](https://en.wikipedia.org/wiki/File_descriptor) on Unix-like systems is just an `int`, and the same `int` can represent a file, a socket, or a pipe. However, the kernel object behind the `int` has no direct type that the user can call, preventing the user from reaching into that data to begin with (the entire point of type erasure)[^opaque].

[^opaque]: Libraries do the same with an [opaque pointer](https://en.wikipedia.org/wiki/Opaque_pointer), a pointer to a struct which is declared in a header but only ever defined in the implementation. The only way into one of those is to reverse engineer its layout.

Both distinctions together make a simple table with a different answer in each corner. Most languages collapse this table into a single `private` keyword, treating everything but an accessible interface as as if they were the same thing as "private".

|               | Accessible | Inaccessible   |
|---------------|------------|----------------|
| **Interface** | `foo`      | *type erasure* |
| **Internal**  | `_foo`     | `@(private)`   |

Every declaration in a library belongs to one of the four corners and it is the role of the library's author to answer each time whether it is part of the interface and whether the user ought to be able to reach it. Treating those as one question is how people end up making things inaccessible when the desire was to just say that something is internal.


## Contract Versus Enforcement

I have lost count of the number of times I have wanted to get at the internals of a library and been prevented from doing so, typically in C++[^leaky]. I will argue that making internals inaccessible can be an act of hubris, as it assumes the author knows better than every user of their library what that user will ever need, and I am sorry but nobody can know that[^bloch]. All an author ought to (and can) say is that there is no guarantee that anything internal will keep working in the future.

[^leaky]: Joel Spolsky put the general case in 2002 as [the Law of Leaky Abstractions](https://www.joelonsoftware.com/2002/11/11/the-law-of-leaky-abstractions/), that "all non-trivial abstractions, to some degree, are leaky".

[^bloch]: The mainstream advice, from Joshua Bloch's [*Effective Java*](https://www.informit.com/store/effective-java-9780134685991) (Item 15), is to make everything as inaccessible as possible because anything public must be supported forever, treating accessibility and being part of the interface as the same thing.

That statement is a *contract* and a contract lives in the documentation and the conventions around a library rather than in the language[^perl]. `private` in the language itself turns that contract into *enforcement*. A convention which is described in the identifier of the declaration (i.e. the name) can still be checked, but by an external tool such as a linter, warning whenever a prefixed `_` name is used from outside its package (as [pylint already does](https://pylint.readthedocs.io/en/stable/user_guide/messages/warning/protected-access.html) for Python classes), and a warning from an outside tool automates the bookkeeping without taking away the escape hatch. Effectively when only using `private`, the library author is trying to solve a problem in the wrong place, the same mistake as a person asking for a `@(private)` block.

[^perl]: Perl framed it the same way long ago, with its [perlmodlib](https://perldoc.perl.org/perlmodlib#NOTE) documentation describing a contract between a module and its user and saying that Perl "doesn't have an infatuation with enforced privacy". It would rather you stayed out of its living room because you were not invited than because it has a shotgun.

Regardless of the author's indent, people will rely on internals, and [Hyrum's Law](https://www.hyrumslaw.com/) states that every observable behaviour of a system will be depended on by somebody once it has enough users, whatever a contract of any kind promises. Making things private does not stop that from happening[^unsafe] and it only makes workarounds uglier and more fragile. The actual answer to this problem is *vendoring* since the user owns their copy of a library, allowing the author to be free to change its internals. Vendoring your own code breaks nothing for anyone until you choose to update—another reason I think [package managers are evil](/article/2025/09/08/package-managers-are-evil/).

[^unsafe]: Java's [`Unsafe.getUnsafe()`](https://github.com/openjdk/jdk8u/blob/master/jdk/src/share/classes/sun/misc/Unsafe.java) even checked that it was being called from inside the JDK. People read its private `theUnsafe` field through reflection instead.

This is a big as to why I designed Odin to be public by default, language-level attribute `@(private)` exists for when something genuinely needs them, along with the convention of `_` . I have made the [longer case for it](/article/2026/05/13/aesthetic-namespacing/#heading-2-2) before.


## Four Different Things

The reason people keep trying to fix things in the wrong place is that most people do not make distinction between the different concepts of a "language" correctly:

* The language,
* The compiler,
* The core library,
* The ecosystem. 

They treat all four distinct concepts as if they are one thing. By the language I mean its syntax and semantics (denotational and operational), and the compiler is what implements those semantics. The core library is typically what comes bundled with the compiler. The ecosystem is everything else (third-party libraries, conventions, and all of the external tooling such as editors, autocompleters, and documentation generators)[^four-meanings].

[^four-meanings]: Luther Tychonievich [makes a similar split](https://luthert.web.illinois.edu/blog/posts/216.html) into syntax, semantics, library, and runtime. But I find that the language is the syntax and semantics together in this example (even if you can separate the concepts), the compiler and core library overlap with the use of the runtime and library, and he does not even mention the ecosystem.

Once you understand this perspective, the private block is a problem in the ecosystem (e.g. the autocompleter shows too much) which someone has tried to solve in the language, and the library author who makes their internals inaccessible is doing the same thing with a contract which belongs in the documentation.

Anyone who has used C or C++ for many years knows these distinctions very well. Those languages force you to know them if you need to be portable. 

* The language itself differs between compilers. 
* Many people avoid the standard library entirely and write their own[^own-std].
* The external tooling (build systems, debuggers, profilers) is separate from the compiler.
* The ecosystem has no consistency either. 

[^own-std]: Electronic Arts explained why it wrote [EASTL](https://www.open-std.org/jtc1/sc22/wg21/docs/papers/2007/n2271.html) in a 2007 paper to the C++ committee, with the standard allocator model as its main complaint. LLVM has its own [containers](https://llvm.org/docs/ProgrammersManual.html#picking-the-right-data-structure-for-a-task) such as `SmallVector` and `DenseMap`, Google's [Abseil](https://abseil.io/docs/cpp/guides/container) and Meta's [Folly](https://github.com/meta/folly/blob/main/folly/docs/FBVector.md) provide their own alternatives to the standard containers, Unreal Engine has [`TArray`](https://dev.epicgames.com/documentation/unreal-engine/array-containers-in-unreal-engine) and `TMap`, Qt has [its own container classes](https://doc.qt.io/qt-6/containers.html), and Bloomberg's [BDE](https://bloomberg.github.io/bde-resources/doxygen/bde_api_prod/group__bsl.html) includes its own implementation of the standard library.

You cannot help but notice that these are four different things. In a language with a single implementation (Python being the obvious example)[^cpython], all four come as one bundle, which means the average user never notices these "seams".

[^cpython]: Python does have [other implementations](https://www.python.org/download/alternatives/) such as PyPy and MicroPython, but CPython is what nearly everyone means by Python.

Fernando Borretti argues that [languages are not separable from their ecosystems](https://borretti.me/article/languages-not-ecosystems) and I argue that is just how most people treat them, but it is not true. That specific distinction is useful because it tells you exactly where a problem should be solved. The language should not change to hide things from an autocompleter nor should the compiler be used to enforce what one sentence in the documentation could have said. 


## Further Reading

* My earlier article [The Aesthetic Problem of Namespacing](/article/2026/05/13/aesthetic-namespacing/), whose "Public By Default" section goes further into escape hatches, and [Package Managers are Evil](/article/2025/09/08/package-managers-are-evil/) for the case for vendoring.
* David Parnas's ["On the Criteria To Be Used in Decomposing Systems into Modules"](https://doi.org/10.1145/361598.361623) (1972), where information hiding comes from.
* Hyrum Wright's [Hyrum's Law](https://www.hyrumslaw.com/).
* Joel Spolsky's ["The Law of Leaky Abstractions"](https://www.joelonsoftware.com/2002/11/11/the-law-of-leaky-abstractions/).
* Perl's [perlmodlib](https://perldoc.perl.org/perlmodlib#NOTE), on privacy by convention.
* Guido van Rossum, Barry Warsaw, and Alyssa Coghlan's [PEP 8](https://peps.python.org/pep-0008/#public-and-internal-interfaces), on public and internal interfaces in Python.
* Peter Bierma's [PEP 842](https://peps.python.org/pep-0842/) (withdrawn) and the [discussion after it was withdrawn](https://discuss.python.org/t/pep-842-postmortem-how-do-we-protect-the-standard-library/108575), for the arguments for and against hiding internals in Python.
* Pylint's [`protected-access`](https://pylint.readthedocs.io/en/stable/user_guide/messages/warning/protected-access.html) check, which warns about the use of `_` names from outside their class.
* The [Go FAQ on Unicode identifiers](https://go.dev/doc/faq#unicode_identifiers), the Go proposals to [export uncased identifiers](https://github.com/golang/go/issues/5763) and to [find a way to export them](https://github.com/golang/go/issues/22188), and the Go 1.4 release notes on [internal packages](https://go.dev/doc/go1.4#internalpackages).
* Predrag Gruevski's ["Checking semver in the presence of doc(hidden) items"](https://predr.ag/blog/checking-semver-for-doc-hidden-items/) and the rustdoc book on [`#[doc(hidden)]`](https://doc.rust-lang.org/rustdoc/write-documentation/the-doc-attribute.html#hidden).
* The Rustonomicon on [working with unsafe](https://doc.rust-lang.org/nomicon/working-with-unsafe.html), for privacy as what keeps `unsafe` code sound.
* Haskell's [`Data.Map.Internal`](https://hackage.haskell.org/package/containers/docs/Data-Map-Internal.html), an internal module which anyone can import but which the versioning policy does not cover.
* Microsoft's documentation for [`EditorBrowsableAttribute`](https://learn.microsoft.com/dotnet/api/system.componentmodel.editorbrowsableattribute).
* OpenJDK's [JEP 260](https://openjdk.org/jeps/260) and [JEP 471](https://openjdk.org/jeps/471), for the history of `sun.misc.Unsafe`.
* Joshua Bloch's [*Effective Java*](https://www.informit.com/store/effective-java-9780134685991), Item 15 ("Minimize the accessibility of classes and members"), for the opposing view on enforcement.
* Paul Pedriana's [EASTL paper (N2271)](https://www.open-std.org/jtc1/sc22/wg21/docs/papers/2007/n2271.html) and the LLVM Programmer's Manual on [picking the right data structure](https://llvm.org/docs/ProgrammersManual.html#picking-the-right-data-structure-for-a-task), for why large C++ projects write their own containers.
* Luther Tychonievich's ["Four meanings of 'a language'"](https://luthert.web.illinois.edu/blog/posts/216.html).
* Fernando Borretti's ["Languages are not Ecosystems"](https://borretti.me/article/languages-not-ecosystems), for the opposing view on ecosystems.
