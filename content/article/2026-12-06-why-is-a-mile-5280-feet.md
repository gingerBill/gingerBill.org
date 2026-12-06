---
{
    "title": "Why Is a Mile 5,280 Feet?",
    "description": "Walk a mile in my shoes, but whose mile?",
    "slug": "why-is-a-mile-5280-feet",
    "author": "Ginger Bill",
    "date": "2026-12-06",
    "series": [
        "By Custom or By Design"
    ],
    "categories": [
        "metrology",
        "philosophy"
    ],
}
---

**TL;DR:** 5,280 = 8 × 40 × 16½, and each of those 3 numbers comes from a different place. It's too complicated to explain here, you're gonna have to read this.

---

I have a gripe with pretty much every explanation I have ever read (or watched) for why a mile is 5,280 feet, which is that they are nearly always either very subtly wrong or they stop one step too early. The most common reason I see is that "a chain is 66 feet and there are 80 chains in a mile"[^pop-chain] (which is true) but it doesn't actually explain anything. Why is a chain 66 feet? And why are there 80 of them? All it has done is replace one odd number with two others, with no explanation. Also this thinking is just backwards. The chain was standardized by Edmund Gunter in 1620[^gunter], whereas the mile of 5,280 feet was written into English law in 1593 (which is 27 years *earlier*) in a statute which never mentions a chain at all[^1593]. So the chain cannot be the reason for the definition of a mile that we know of today, and if anything, the chain was made to fit the things the mile was already made of.

[^pop-chain]: For example, a [University of Wisconsin forestry handout](https://forestry.extension.wisc.edu/files/2023/05/fem_045.pdf) asks why a chain is the odd length of 66 feet and answers with the conversions that length makes convenient, and [Ken Meyer](https://kenmeyer.neocities.org/mile2.pdf) explains the factor of 11 in 5,280 by surveyors measuring in 66-foot chains. Neither is wrong; both stop at the chain.

[^gunter]: Edmund Gunter, *De Sectore et Radio* (1620), is the usual citation for the chain. Nicholson (1912) only says "about 1600", and I have not seen Gunter's own description of it.

[^1593]: *An Acte againste newe Buyldinges*, 35 Eliz. I c. 6, s. 8, which received royal assent on 10 April 1593, printed in *Statutes at Large* (1763), vol. II, p. 676. In the original spelling it says "a Myle to conteyne Eight Furlonges, and everie Furlonge to conteyne Fortie Lugges or Poles, and every Lugg or Pole to conteyne Sixtene Foote and Halfe", as quoted in [this paper](https://churchofchrist.org/one-mile-square/) and (in modern spelling) in [Mile](https://en.wikipedia.org/wiki/Mile).

The other explanations you will usually hear are that the Romans did it (1000 paces)[^pop-roman] and that Queen Elizabeth I changed it[^pop-elizabeth], or that the "Saxon foot" was shortened so that 4,800 feet became 5,280[^pop-saxon]. Each of these has an element of the truth to it, but none of them is the actual answer, and I'd argue the reason is the same in every case, which is that people stop asking "why?" as soon as they get a number back. So my approach in this article (and series) is to keep asking why that number, until the answer is no longer a number but a person, a tool, or a field.

[^pop-roman]: For example, Indiana Public Media's ["A Moment of Science"](https://indianapublicmedia.org/amomentofscience/mile-5280-feet/), which has the British adopting the Roman mile of about 7½ furlongs and then lengthening it to 8. The arithmetic is right, but it squeezes several centuries into one decision.

[^pop-elizabeth]: For example, [NIST Handbook 44, Appendix B](https://www.nist.gov/system/files/documents/2024/01/14/NIST%20HB%2044%202024%20Appendix%20B%20Units%20and%20Systems%20of%20Measurement.pdf), which says that Queen Elizabeth changed the mile to 5,280 feet by statute, and [Mental Floss](https://www.mentalfloss.com/article/25108/why-are-there-5280-feet-mile-making-sense-measurements), which has Parliament setting out in 1592 to determine the length of the mile. Wikipedia's [Chain (unit)](https://en.wikipedia.org/wiki/Chain_(unit)) says the mile was "redefined" in 1593.

[^pop-saxon]: The plainest version is in Childcraft's [*Mathemagic*](https://worldofchildcraft.com/mathemagic/inches-feet-yards-miles/), which says that Elizabeth I changed the number of feet in the mile to match the rod and the furlong, and that the old mile of 4,800 Saxon feet was the same distance as 5,280 modern feet. It gives no source. It is repeated in Jim Wakefield's [*From the Rollrights to Stonehenge—a measure*](http://www.dozenalsociety.org.uk/pdfs/Rollrights08.pdf) (2006), a Dozenal Society essay which mentions *Mathemagic* but gives no citation for the claim itself. Britannica's ["mile"](https://www.britannica.com/science/mile) has a related version with a larger foot from northern Germany, a furlong of 625 of them and a mile of 5,000, and Wikipedia's [English units](https://en.wikipedia.org/wiki/English_units_of_measurement) says the foot was redefined to 10/11 of its old value, which carries Wikipedia's own "dubious" tag.

One thing I need to make extremely clear before starting because it matters a lot more here than it usually would. When I write "feet" with no qualifier, I mean **today's** foot of exactly 304.8 mm[^foot1959]. Many of the people in this story used a "foot" of a different length, and a lot of them were not counting in feet in the first place. I will give metres next to pretty much every length so that there is always one fixed thing to compare against[^units].

[^foot1959]: The international yard and pound agreement, signed on 1 July 1959 by the United States, the United Kingdom, Canada, Australia, New Zealand, and South Africa, fixed the yard at 0.9144 m exactly, which makes the foot 304.8 mm. See [International yard and pound](https://en.wikipedia.org/wiki/International_yard_and_pound). In the United Kingdom it was brought in by the Weights and Measures Act 1963 (c. 31) and took effect on 1 January 1964, and it is still the law, as the [Weights and Measures Act 1985](https://www.legislation.gov.uk/ukpga/1985/72/section/1), s. 1, says that "the yard shall be 0.9144 metre exactly".

[^units]: And no, that is not an argument for or against any particular set of units. I'll use whatever is in front of me, as long as people are consistent and write the units down.

## The "Answer"

A mile is 8 furlongs, a furlong is 40 rods, and a rod is 16½ feet.

```
8 × 40 × 16½ = 5,280
````

This is what the statute of 1593[^1593] states, nearly word for word, and it is where most of the better explanations stop. But all it does is move the question again. Why 8? Why 40? And why on God's green earth 16½?

Each of these three numbers does have their own history and they get older (and less certain) the further in you go. This means I am going to take them from the outside in.

## Why 8?

The mile itself is a Roman idea. *Mille passus* just means "a thousand paces", but a Roman pace (*passus*) is not what most people would call a pace today. It is the full stride, left-right-left, measured from where one foot lands to where that same foot lands again--it is 2 steps and not 1[^pace]. For a marching soldier this was reckoned as 5 Roman feet (about 1.48 m), making the Roman mile 5,000 Roman feet[^roman-mile]. As for why 1,000 of them, I don't think there is anything deeper to it than 1,000 (M) being a nice round number that the Romans liked to count in, and the roads were then measured out and marked with a stone at every 1,000[^thousand]. However, the Roman foot was shorter than today's (about 295.8 mm), which means a Roman mile was about 1,479 m, or 4,852 of today's feet[^roman-foot].

[^pace]: William Smith (ed.), *A Dictionary of Greek and Roman Antiquities* (John Murray, London, 1875), under [*Passus*](https://penelope.uchicago.edu/Thayer/E/Roman/Texts/secondary/SMIGRA*/Passus.html), which says that the *passus* was 5 Roman feet (citing Columella and Vitruvius) and that it "was not the single step (*gradus*), but the double step", and under [*Gradus*](https://penelope.uchicago.edu/Thayer/E/Roman/Texts/secondary/SMIGRA*/G.html), which gives the step as half a pace, or 2½ feet. 5 × 295.8 mm = 1.479 m.

[^thousand]: The stones were the *miliaria* (milestones), from the same word, and *mille passuum* was usually just abbreviated to "M.P." Smith's *Dictionary*, under [*Milliare*](https://penelope.uchicago.edu/Thayer/E/Roman/Texts/secondary/SMIGRA*/Milliare.html), says that the laying down of milestones along the roads is commonly ascribed to Gaius Gracchus, which is from Plutarch's life of him, where he has every road measured and a stone column set up at the end of each mile. The measuring itself was done by surveyors with a 10-foot rod (the *decempeda*), and Vitruvius (X.9) even describes a cart which counted off the miles by dropping a pebble into a box. I have not found any ancient source for the popular story that the miles were counted out by soldiers pacing.

[^roman-mile]: Smith's *Dictionary* (1875), under [*Milliare*](https://penelope.uchicago.edu/Thayer/E/Roman/Texts/secondary/SMIGRA*/Milliare.html), which gives the Roman mile as 1,000 paces of 5 feet each, and works it out as 1,618 English yards (1,479.5 m) taking the Roman foot as 11.6496 English inches. The foot behind it was standardized under Agrippa in about 29 BC; see Soren (1999), p. 184, as cited in [Mile](https://en.wikipedia.org/wiki/Mile).

[^roman-foot]: My own arithmetic. 1,479 m ÷ 5,000 = 295.8 mm for the Roman foot, and 1,479 m ÷ 0.3048 = 4,852 feet.

The Romans divided their mile into 8 *stadia* of 625 Roman feet each (about 185 m)[^stadia], and this is the first odd number of the article. Why 625? Because the *stadium* wasn't originally Roman; it was the Greek *stadion* of 600 Greek feet, and since the Greek foot was a little longer than the Roman one (in the ratio of 25:24), 600 Greek feet came out as 625 Roman feet[^stadion]. Please keep that in mind (because it is going to happen again and again) but a perfectly round number in one system will become an odd-looking one it was written down in another system.

[^stadia]: [Stadion (unit)](https://en.wikipedia.org/wiki/Stadion_(unit)) and [Furlong](https://en.wikipedia.org/wiki/Furlong). 625 × 295.8 mm = 184.9 m.

[^stadion]: Smith's *Dictionary*, under [*Milliare*](https://penelope.uchicago.edu/Thayer/E/Roman/Texts/secondary/SMIGRA*/Milliare.html), which says that the Roman mile contained 8 Greek *stadia*, and Lewis and Short's *A Latin Dictionary* (1879), under [*stadium*](https://atlas.perseus.tufts.edu/dictionaries/entry/urn:cite2:scaife-viewer:dictionary-entries.atlas_v1:lat.ls.perseus-eng2-n45225), which gives it as 125 paces or 625 Roman feet. Smith's own *School Dictionary of Greek and Roman Antiquities* (1873), p. 301, has it as "600 Greek or 625 Roman feet".

Going further forward in history, the English already had a unit of roughly the same size as the *stadium*, which was the furlong, and from about the 9<sup>th</sup> century English writers translating from Latin used "furlong" wherever the original said *stadium*[^gloss]. Anyone educated enough to read Latin knew that a Roman mile contained 8 *stadia*, and that is how an English mile came to contain 8 furlongs. In other words, the 8 is not really a measurement of anything; it is a translation.

[^gloss]: The *Oxford English Dictionary* (first edition), under [*furlong*](https://wehd.com/37/Furlong.html), says that as early as the 9<sup>th</sup> century the furlong was regarded as the equivalent of the Roman *stadium*, and that this is why it has always been the name for ⅛ of an English mile. Its earliest quotation for that sense is the Old English translation of Bede, of about 900. See also H. Arthur Klein, *The Science of Measurement: A Historical Survey* (1988), p. 69, as cited in [Mile](https://en.wikipedia.org/wiki/Mile).

The two words (stadium and furlong) have nothing to do with each other, which is worth pointing out because they look nothing alike (obviously). *Stadium* is the Latin spelling of the Greek *stadion*, which was both the unit and the running track of that length (and is where the modern word "stadium" comes from)[^stadium-word]. "Furlong" is plain Old English, from *furh* (furrow) and *lang* (long), i.e. the length of a furrow in a ploughed field[^furrow-word], and I will come back to why that matters. This was never one word turning into another, rather it was a translator reaching for the nearest English unit of about the right size[^translating], in the same way that somebody today might translate "metre" as "yard" for a casual reader even though the two are not equal (a *stadium* was about 185 m and the farmer's furlong about 201 m).

[^stadium-word]: Latin *stadium*, "a measure of length, a race course", from the Greek *stadion*, "a measure of length, a running track", and especially the track at Olympia, which was one *stadion* long. See Lewis and Short, *A Latin Dictionary* (1879), under *stadium*, and Liddell and Scott, *A Greek–English Lexicon*, under στάδιον, both as given in [Wiktionary](https://en.wiktionary.org/wiki/stadium).

[^furrow-word]: Old English *furlang*, from *furh* (furrow) and *lang* (long), originally "the length of the drive of the plough before it is turned" and usually 40 rods. See Bosworth and Toller, *An Anglo-Saxon Dictionary*, under [*fur-lang*](https://bosworthtoller.com/46662), and the *Middle English Dictionary*, under [*furlong*](https://quod.lib.umich.edu/m/middle-english-dictionary/dictionary/MED17984).

[^translating]: Bosworth and Toller list "translating Latin *stadium*" as its own sense of [*fur-lang*](https://bosworthtoller.com/46662), with examples from Old English glossaries. The same habit carried on for centuries, as the Wycliffite Bible of about 1384 gives "sixty furlongis" for the Latin *stadiorum* at Luke 24.13 (quoted in the [*Middle English Dictionary*](https://quod.lib.umich.edu/m/middle-english-dictionary/dictionary/MED17984)). It was not the only choice either, as the Northumbrian glosses use *spyrd* for *stadium* where the West Saxon ones use *furlang* (Bosworth and Toller, under [*spyrd*](https://bosworthtoller.com/28607)).

## Which Furlong?

The problem with this is that "furlong" now meant two completely different things.

The first was the bookish one I have just described, which is ⅛ of a mile of 5,000 feet, which is 625 feet. The second was the one that farmers actually used, which was the length of a ploughed strip, and that was 40 rods. With the rod at 16½ feet, that comes to 660 of today's feet (about 201 m)[^furlong-len], but I want to stress that nobody who used it would have ever described it that way. To them it was just "forty rods".

[^furlong-len]: 40 × 16½ = 660 feet, and 660 × 0.3048 = 201.168 m.

Both of these were alive at the same time, and sometimes in the same book. Richard Arnold's *Customs of London* (printed around 1500) gives a table of lengths in which 5 feet make a pace, 125 paces make a furlong, and 8 furlongs make an English mile, which is the bookish mile of 5,000 feet. Since Arnold gives his perch as 16½ feet, his feet are effectively ours and his mile is 1,524 m. But he then goes on to describe that very same furlong in the farmer's unit, as "xxxviij perchis sauf ij fote"[^arnold], i.e. 38 perches less 2 feet.

    38 × 16½ − 2 = 625

[^arnold]: Richard Arnold, [*The Customs of London, otherwise called Arnold's Chronicle*](https://archive.org/details/customsoflondono00arno) (first printed about 1502; edited by Francis Douce, London, 1811). The passage, as transcribed by [Old Hampshire Mapped](https://oldhampshiremapped.org.uk/hantsmap/topics/oldmile.htm), runs "XVI fote and a half makith a perch ... VIC foote by fife score to the C making a furlong, that is XXXVIII perchis sauf II fote, VIII furlong make an English myle, that is VM foote". The table of 5 feet to the pace and 125 paces to the furlong is quoted by Edward Nicholson, [*Men and Measures*](https://www.gutenberg.org/ebooks/56290) (1912), chapter V.

Somebody had to sit down and work that out, and there is a Canterbury text which does the same sum in the other direction and gets a mile of 7½ furlongs, 3 perches, and 2 hands[^canterbury]. These are people converting by hand between two different units that happen to share a name. Confusingly, that very same sentence of Arnold's also says that 600 "feet" make a furlong, and I honestly do not know which foot he meant by that, but I will come back to it later.

[^canterbury]: The Latin is quoted on sizes.com under "mile", which describes it as written by a monk at Canterbury about a century after the text which defines the perch by the king's iron yard. It begins *Quinque pedes faciunt passum unum. Centum viginti quinque passus faciunt stadium unum. Octo stadia faciunt unum miliare*, i.e. the bookish mile of 5 feet to the pace, 125 paces to the *stadium*, and 8 *stadia* to the mile, and then notes that the common perch is 16½ feet "after the King's standard" before giving the conversion. I have not been able to see which manuscript it is. The arithmetic does work, as 7½ × 660 + 3 × 16½ + 2 hands of 4 inches = 5,000 feet.

And to make things worse, neither of these was the mile that people actually travelled by. For most of the Middle Ages, the mile on English roads was a much longer one, and since nobody ever defined it, it has to be recovered from old maps and itineraries by comparing the distances they state against the real ones[^oldmile].

| Source                             | Date         | Its mile (in statute miles) |
|------------------------------------|--------------|-----------------------------|
| The Gough Map[^gough-map]          | 14th century | about 1.3                   |
| William of Worcester's itineraries | 1477–80      | about 1.5                   |
| Saxton's map of Hampshire[^saxton-map] | 1575         | 1.25                        |
| Harrison's *Description of Britain* | 1577        | 1.25                        |
| Speed's map of Hampshire[^speed-map] | 1611         | 1.22                        |

[^gough-map]: Oxford, Bodleian Library, MS. Gough Gen. Top. 16, which the [Bodleian's catalogue](https://medieval.bodleian.ox.ac.uk/catalog/work_13129) dates to the third quarter of the 14<sup>th</sup> century (about 1360). You can look at the whole map on the Bodleian's [Gough Map site](https://goughmap.bodleian.ox.ac.uk/).

[^saxton-map]: Christopher Saxton, *Southamtoniae* (1575), published in his *Atlas of England and Wales* (1579). There is a copy to look at in the [Hampshire Cultural Trust's collection](https://collections.hampshireculture.org.uk/object/saxtons-map-hampshire-1575), and Old Hampshire Mapped has a page on its [scale line](https://oldhampshiremapped.org.uk/hantsmap/saxton1/SAX1SCL.htm), which is 10 miles long and marked *Scala Miliarum*. Measured against the real distances between towns, Saxton's mile comes out at 1.25 statute miles (their [research notes](https://oldhampshiremapped.org.uk/hantscat/html/HMAP0217.htm) say 1.22).

[^speed-map]: John Speed, *Hantshire described and divided* (1611), published in his *Theatre of the Empire of Great Britain*. There is a copy in the [Hampshire Cultural Trust's collection](https://collections.hampshireculture.org.uk/object/john-speeds-map-hampshire-1611), and Old Hampshire Mapped has a page on its [scale line](https://oldhampshiremapped.org.uk/hantsmap/speed1/SPD1SCL.htm), which is labelled "The Scale of Miles". Speed's mile comes out at 1.22 statute miles.

[^oldmile]: Figures from Old Hampshire Mapped, ["The Old English Mile"](https://oldhampshiremapped.org.uk/hantsmap/topics/oldmile.htm), which draws on Close (1930), Karslake (1931), and Petrie (1884).

A mile of 1.25 statute miles is 10 of the farmer's furlongs (about 2,012 m), and a mile of 1.5 is 12 of them, which was also the length of the medieval league[^league]. Flinders Petrie argued back in the 1880s that the "old English mile" had been 10 furlongs since at least the 13<sup>th</sup> century[^petrie], which is one reading of the evidence and not a settled one. But what is clear is that the mile people travelled by was around a quarter longer than ours[^old-mile-size], and that it had nothing whatsoever to do with 5,000 feet.

[^league]: Nicholson, *Men and Measures* (1912), chapter V, where the English league is *duodecim quaranteinis*, 12 furlongs of 40 rods. The Chronicle of Battle Abbey defines its *leuga* the same way with a perch of 16 feet; see [League (unit)](https://en.wikipedia.org/wiki/League_(unit)).

[^old-mile-size]: J. H. Andrews (2003), p. 70, and I. M. Evans, "A Cartographic Evaluation of the Old English Mile", *The Geographical Journal* 141(2) (1975), p. 259, both give about 1.3 statute miles and say it varied by time and place. Chaney (1911), p. 484, gives 79,200 or 79,320 inches, which is 1.25. All as cited in [Mile](https://en.wikipedia.org/wiki/Mile).

[^petrie]: W. M. Flinders Petrie, "The Old English Mile", *Proceedings of the Royal Society of Edinburgh* 12 (1884), pp. 254–266.

So by the 16<sup>th</sup> century, England had a long mile on the roads, a book mile of 5,000 feet in London, and 2 furlongs with the same name.

## So What Happened in 1593?

In 1593, Parliament passed *An Acte againste newe Buyldinges*. London was growing too quickly, and the Act prohibited any new building within 3 miles of the gates of the City. But to say what "3 miles" meant, the Act had to say what a mile was, and it does this (in passing) by stating that a mile is 8 furlongs, each furlong 40 poles, and each pole 16½ feet[^1593]. And that's kind of it. That is the entire origin of the statute mile, a definition given in passing in what is effectively a planning law.

To be clear, Parliament did not invent anything here. Both of the numbers were already in common use, and their product was already in print. What the Act actually did was *choose*. It took the count from the book mile (8 furlongs), and it took the furlong from the farmer (40 rods). The long mile of the roads simply lost, which is why the statute mile is shorter than the miles on Saxton's[^saxton-map] and Speed's[^speed-map] maps.

Why the farmer's furlong and not the bookish one? As far as I can tell, it is because rents, holdings, and deeds were all measured in rods and furlongs, meaning that changing the furlong would have meant changing every single field in England, whereas nothing really depended on the mile. It was the one unit that could be moved without anybody losing anything[^why-field].

[^why-field]: The [Online Etymology Dictionary](https://www.etymonline.com/word/furlong), under *furlong*, gives this reason, that the furlong mattered in records of land deeds where the mile hardly appears, which is why it was thought better to redefine the mile than the furlong. The same reasoning is on sizes.com under "mile", which puts it as a choice between making the furlong 625 feet and making the mile 5,280. I have not found who first states it.

It also didn't take effect straight away, or anything close to it. John Cowell's law dictionary of 1607 still gives both 5,000 and 5,280 feet for the mile[^cowell]. Ogilby's road atlas of 1675[^ogilby-map] was the first to use the statute mile for the main roads, and even he used customary miles for places off them. Morden's county maps of 1695[^morden-map] carry 2 or 3 different scale bars at once (which Petrie read as miles of 10, 9, and 8 furlongs, although the scale bars I have found measurements for do not fit that especially well), and on maps of Hampshire the statute mile only really becomes the norm around the middle of the 18<sup>th</sup> century[^maps]. It took the Weights and Measures Act of 1824[^1824] to finish the job, which is over 2 centuries after the "definition".

[^ogilby-map]: John Ogilby, *Britannia* (1675), a book of road strip maps drawn at one inch to one statute mile. Old Hampshire Mapped has the [strips that cross Hampshire](https://oldhampshiremapped.org.uk/hantsmap/ogilby/OGY1NTRO.htm) and a page on their [scale](https://oldhampshiremapped.org.uk/hantsmap/ogilby/OGY1SCL.htm), which quotes Ogilby's own statement of it.

[^morden-map]: Robert Morden's county maps for the 1695 edition of Camden's *Britannia*, edited by Edmund Gibson. His [map of Hampshire](https://oldhampshiremapped.org.uk/hantsmap/morden2/MRD2SCL.htm) has 2 scale lines of 10 miles each, which come out at about 1.23 and 1.13 statute miles ([research notes](https://oldhampshiremapped.org.uk/hantscat/html/HMAP0168.htm)). Most of the others have 3, labelled "Great", "Middle", and "Small". On his [map of Essex](https://oldessexmaps.co.uk/gallery17C/morden1695.html) the 3 scales of 10 miles measure 78 mm, 73 mm, and 68.2 mm, and on his [North Riding of Yorkshire](https://lakesguides.co.uk/html/maps/m02555.htm) they measure 64.3 mm, 62.6 mm, and 56.2 mm. The ratios are my own arithmetic, and come to about 1.14 to 1.07 to 1 for Essex and 1.14 to 1.11 to 1 for the North Riding, which is not the same from one county to the next. The figures of 1.29, 1.17, and 1.07 statute miles are from Old Hampshire Mapped's page on the old English mile.

[^cowell]: John Cowell, *The Interpreter* (1607), under "mile". I only have this second-hand, from [Mile](https://en.wikipedia.org/wiki/Mile) and from sizes.com under "mile", which says that Cowell regarded the mile of 5,280 feet as the one intended in contracts and statutes.

[^maps]: All from Old Hampshire Mapped, ["The Old English Mile"](https://oldhampshiremapped.org.uk/hantsmap/topics/oldmile.htm), which measured the scale of each county map against the National Grid. Ogilby (1675) comes out at 1.01 statute miles, Morden (1695) at 1.23 with scale bars of about 1.29, 1.17, and 1.07, and the maps from Kitchin (1751) to Faden (1796) at 0.97 to 1.03.

[^1824]: [Weights and Measures Act 1824](https://www.legislation.gov.uk/ukpga/Geo4/5/74/pdfs/ukpga_18240074_en.pdf), 5 Geo. IV c. 74, s. I, which defines the mile as 1,760 imperial yards for the whole of the United Kingdom.

So the 5,280 is 8 × 660, and the 8 is Roman. Which means the next question is where the 660 comes from.

## Why 40?

A furlong is literally a "furrow long"[^furrow], meaning the length of the furrow in a ploughed strip, and that strip was the acre. An acre was 40 rods long and 4 rods wide[^acre], and the rod was the ploughman's own tool, i.e. the pole he drove the oxen with, which he could then lay on the ground to mark off the width of a strip[^nicholson].

[^furrow]: Old English *furh* (furrow) and *lang* (long). See [Furlong](https://en.wikipedia.org/wiki/Furlong).

[^acre]: The Composition of Yards and Perches, in *Statutes of the Realm*, vol. I, p. 206, which gives the acre as 40 perches in length and 4 in breadth. The same 4-by-40 shape is on the Continent from the 8<sup>th</sup> century; see Reguin (2012), citing the *Lex Baiwariorum*. In the English of Ruffhead's *Statutes at Large* (1765) it reads "40 perches in length and 4 in breadth make an acre", as quoted in [Composition of Yards and Perches](https://en.wikipedia.org/wiki/Composition_of_Yards_and_Perches).

[^nicholson]: Nicholson, *Men and Measures* (1912), chapter V. This is his account from 1912 and should be read as such.

So the round numbers are 4 and 40, and they are counts of **rods**, not feet. Nobody measured a furlong in feet, which is exactly why 660 looks odd to us and 40 does not.

Before going any further, it helps to know what the fields these numbers come from actually looked like, because they were nothing like a modern field. A village's arable land was not divided up into big plots with one owner each. It was cut into long narrow strips of about an acre or half an acre, separated by nothing more than a ridge of unploughed turf, and the strips lay side by side in blocks which were themselves called furlongs (or "shots"), each block being one furrow-length across[^strips], and nobody's land was all in one place. A person's holding was made up of many separate strips scattered all over the village's fields and mixed in amongst everybody else's, to the point that at Hitchin (where the old layout survived long enough to be mapped) one part of the fields alone had 289 parcels shared between 48 owners[^scattered].

[^strips]: Seebohm, chapter I, pp. 2–6, describing the open fields of Hitchin in Hertfordshire. The strips were *seliones* in Latin and the blocks were *quarentenae*, which is the "forty" again.

[^scattered]: Seebohm, pp. 7–8, with the count in the table on p. 16. He reckons each owner had about 3 times as many parcels again across the whole parish.

So the acre was never really "an area" in the way we think of it now. It was one strip, i.e. one day's ploughing for the team, 1 furrow long and 4 rods wide, and a person's land was counted in how many of those strips they had.

But why on earth would anybody scatter their land about like that? It is obviously inconvenient, and people at the time knew that it was[^inconvenient]. The oldest answer is also the one which has the most to do with units, and it is Seebohm's again[^coaration]. A team of 8 oxen was far more than one ordinary household could own, which meant the ploughing was done jointly, with each household putting in what it had (an ox or two, the irons, the plough itself, or the labour). The Welsh laws, which are attributed to Hywel Dda in the 10<sup>th</sup> century (although the manuscripts we have are later), describe how the results were shared[^welsh-laws]. Each day the team ploughed 1 strip, and the strips were handed out in a fixed order. The 1<sup>st</sup> went to the ploughman, the 2<sup>nd</sup> to whoever supplied the irons, the 3<sup>rd</sup> and 4<sup>th</sup> to the owners of the 2 best oxen, the 5<sup>th</sup> to the driver, the 6<sup>th</sup> to the 11<sup>th</sup> to the owners of the other 6 oxen, and the 12<sup>th</sup> to the upkeep of the plough. Then the round started again.

[^inconvenient]: Seebohm, p. 124, who notes that Arthur Young was complaining about it in the 18<sup>th</sup> century and that it is what made the Enclosure Acts necessary.

[^welsh-laws]: Aneurin Owen (ed.), *Ancient Laws and Institutes of Wales* (London, 1841), vol. I, Venedotian Code, Book III, "Of co-tillage", pp. 314–315, with the Welsh text and an English translation on facing pages. Owen reconstructed the codes from manuscripts of the 12<sup>th</sup> and 13<sup>th</sup> centuries, which means "10<sup>th</sup> century" is the traditional date of the laws and not of the text; see T. P. Ellis, [*Welsh Tribal Law and Custom in the Middle Ages*](https://historyofeconomicthought.mcmaster.ca/ellis/WelshTribalLaw01.pdf) (Oxford, 1926), who also has a chapter on co-tillage.

[^coaration]: Seebohm, chapter IV, section III, pp. 118–125, from the Welsh laws. The Welsh strip was the *erw*, which was both the strip itself and a day's joint ploughing (which ended at midday), and 12 of them made a round.

If that is how the ploughing was done, then scattering is not a mystery at all. Your strips are simply the days that were yours, and since each day's strip lies next to the one ploughed the day before, yours can never be next to each other. Somebody who put in 1 ox got 1 strip in every 12, and only somebody who owned an entire team of 8 could plough without partners and so have their land in one piece. It also means that a holding was really a share in the ploughing, counted in days, long before it was a fixed set of plots, and the scattering was left over once the sharing had stopped.

To be clear, this is not the only explanation, and historians have been arguing about it ever since. Paul Vinogradoff thought it was about fairness, with everybody getting some of the good land and some of the bad[^vinogradoff]. Others have put it down to land being divided between heirs, or to the fields being cleared from the waste a bit at a time[^other-theories]. In the 1970s Deirdre McCloskey argued that it was a form of insurance, since a hailstorm or a flood or a frost which ruins one part of the fields will not ruin all of them, and a household with strips everywhere is less likely to starve in a bad year[^mccloskey]. Stefano Fenoaltea then argued that McCloskey was wrong as well[^fenoaltea]. I am not going to pretend to settle a century-old argument between economic historians in a digression. But what matters for this article is that every one of those explanations takes the strip for granted. Whatever the reason was for scattering them, the thing being scattered was a day's work.

[^other-theories]: Both are in the list of older explanations which McCloskey (1972) goes through, and in the list in ["The function of open-field farming"](https://www.tandfonline.com/doi/full/10.1080/01433768.2020.1753984), *Landscape History* (2020), which gives them as partible inheritance and piecemeal reclamation.

[^vinogradoff]: Paul Vinogradoff, *Villainage in England* (Oxford, 1892). Maitland (1897) takes a similar view.

[^mccloskey]: Donald (now Deirdre) N. McCloskey, ["The Enclosure of Open Fields: Preface to a Study of Its Impact on the Efficiency of English Agriculture in the Eighteenth Century"](https://www.2017.iasc-commons.org/wp-content/uploads/2016/10/McCloskey_The-enclosure-of-open-fields.pdf), *The Journal of Economic History* 32(1) (1972), pp. 15–35, which also lists the older explanations (common ploughing, inheritance, clearing of the waste, and equality) and rejects each of them. The argument is developed in ["The Prudent Peasant: New Findings on Open Fields"](https://resolve.cambridge.org/core/journals/journal-of-economic-history/article/prudent-peasant-new-findings-on-open-fields/601E04D97A14753C404FA56067C61B1E), in the same journal (1991).

[^fenoaltea]: Stefano Fenoaltea, ["Transaction Costs, Whig History, and the Common Fields"](https://journals.sagepub.com/doi/10.1177/003232928801600202), *Politics & Society* 16 (1988). For a recent summary of all the competing theories, see ["The function of open-field farming – managing time, work and space"](https://www.tandfonline.com/doi/full/10.1080/01433768.2020.1753984), *Landscape History* (2020), and Mark Bailey, ["Beyond the Midland field system"](https://www.bahs.org.uk/AGHR/ARTICLES/58_2_1_Bailey.pdf), *Agricultural History Review* 58 (2010).

That still leaves the numbers themselves, because 40 and 4 are not obviously natural numbers either. Why would a furrow be 40 rods long? And why would an acre be 4 rods wide? As far as I can tell, nobody at the time ever wrote down a reason, but there is a decent argument for the 40, which comes from Frederic Seebohm in the 1880s[^seebohm]. His argument is that 40 rods is simply 4 times 10 rods, where 10 rods (or thereabouts) was the furrow that 1 yoke of oxen could plough in one go, and the northern plough was pulled by 4 yokes. This was a common practice too as the Romans also measured their land by ploughing. Their *actus* was the length of furrow that a yoke of 2 oxen could plough before needing a rest, and it was 120 Roman feet, which is 12 of their 10-foot rods (the Greek equivalent was 100 feet, i.e. 10 rods), and Columella says outright that a furrow longer than that is too much for a pair of oxen[^columella]. However, the heavy plough used north of the Alps was not pulled by 2 oxen but by 8, and a team 4 times the size can pull a furrow about 4 times as long, which takes the 10 or 12 rods of the south to about 40 in the north[^eight-oxen]. There is also a much more practical reason for wanting the furrow to be long, which is that turning a team of 8 oxen around at the end of it is an enormous pain and you want to do it as rarely as possible[^turning]. And I'd add that 40 is a very comfortable number to stop at if you already count in scores, since it is just 2 of them[^scores].

[^eight-oxen]: Seebohm, pp. 386–388, who says the common plough of the English, Welsh, and Scottish was drawn by a team of 8 oxen, and that such a team would naturally have a furrow about 4 times as long as that of a single yoke. The team of 8 is also the standard plough team behind the Domesday carucate; see Maitland, *Domesday Book and Beyond* (1897), and [Carucate](https://en.wikipedia.org/wiki/Carucate). To be clear, the step from "4 times the oxen" to "4 times the furrow" is Seebohm's reasoning and not something any medieval source states.

[^seebohm]: Frederic Seebohm, [*The English Village Community*](https://www.gutenberg.org/files/46354/46354-h/46354-h.htm) (1883), chapter X, section V, pp. 384–388.

[^columella]: Columella, *De Re Rustica*, II.2.27, as cited by Seebohm, p. 387, note 600. The text and a translation are on [LacusCurtius](https://penelope.uchicago.edu/Thayer/E/Roman/Texts/Columella/de_Re_Rustica/2*.html). Pliny says the same of the *actus*, that it was as much as the oxen could plough at a single spell, and was 120 feet (*Natural History*, XVIII.3, as quoted in [Jugerum](https://en.wikipedia.org/wiki/Jugerum)).

[^turning]: This is the usual explanation for the long strips, and it goes back to Marc Bloch in 1931 and was popularized by Lynn White Jr., *Medieval Technology and Social Change* (Oxford, 1962), pp. 39–78. White's shorter account, ["Technology in the Middle Ages"](https://users.manchester.edu/facstaff/ssnaragon/kant/lp/Readings/White,%20Plow.html), in Kranzberg and Pursell (eds), *Technology in Western Civilization*, vol. 1 (Oxford, 1967), pp. 66–79, says that with the heavy plough "squarish fields gave way to long strip-fields", and that few peasants owned 8 oxen, which is why the ploughing was co-operative. It should be said that White's wider thesis about the heavy plough has been argued over a great deal since.

[^scores]: This one is my own guess and not Seebohm's.

What makes me think Seebohm was on to something is that the 40 is not peculiar to England, which is what you would expect if it comes from the plough and not from anybody's law. The exact same shape of 40 rods by 4 turns up in Bavarian law in the 7<sup>th</sup> or 8<sup>th</sup> century (depending on who is dating the law) as the *andecena*, which was a day's ploughing owed by the tenants of the church and was measured with a Roman rod of 10 feet, and it turns up again in Frankish records of the 9<sup>th</sup> century[^seebohm-shape]. And the Latin name used for the furlong in English documents was *quarentena*, which literally just means "a forty"[^quarentena].

[^seebohm-shape]: Seebohm, pp. 384–385, who dates the Bavarian law to the 7<sup>th</sup> century. Reguin (2012) cites the same law, the *Lex Baiwariorum*, for the 8<sup>th</sup>.

[^quarentena]: Bosworth and Toller, under [*fur-lang*](https://bosworthtoller.com/46662), quote a law in which "three miles and three furlongs" is *quarentenis* in the Latin version. Nicholson (1912), chapter V, gives the English league as *duodecim quaranteinis*, i.e. 12 forties.

The 4 is harder, and the first thing to notice is that it is not really "4 rods" at all. It is 4 roods. A strip which is 1 rod wide and a furlong long was called a rood (which is the same word as "rod"), and an acre was 4 of those lying side by side[^rood]. A strip was always divided along its length (as to keep the furrow long and the number of turns down)[^rood-quarter], and half-acre strips were common[^half-acres]. Halve one of those again and you have the rood. In other words, 4 is what you get from halving twice. An acre of 4 rods can be split into halves and then quarters with nothing but the pole, whereas one of 3 or 5 rods cannot, which is the same reason that a gallon is 4 quarts. To be clear, that is an argument from convenience and I have no source which states it, but it is the best explanation I can offer.

[^rood]: Seebohm, chapter I, and F. W. Maitland, [*Domesday Book and Beyond*](https://www.gutenberg.org/files/43255/43255-h/43255-h.htm) (1897), pp. 373–386, who says that "rood" and "rod" are all one and that an acre is always divided by lines parallel to its long sides.

[^rood-quarter]: F. W. Maitland, [*Domesday Book and Beyond*](https://www.gutenberg.org/files/43255/43255-h/43255-h.htm) (1897), Essay III, section 1 ("Measures and Fields"), at notes 1299 and 1300 of the Project Gutenberg edition, who says that the rood is a quarter of an acre, that "rood" and "rod" are the same word, and that an acre is always divided by lines parallel to its long sides so as not to shorten the furrow. K. P. Witney, ["Kentish Land Measurements of the Thirteenth Century"](https://www.kentarchaeology.org.uk/journal/109/kentish-land-measurements-thirteenth-century), *Archaeologia Cantiana* 109, finds the same thing in Kent, where the acre was thought of as a furlong strip 4 *gyrds* wide, a strip a single *gyrd* wide was a quarter of an acre, and that strip was itself called a "rod" (now "rood"). Seebohm, p. 3, has the half-acre strips at Hitchin.

[^half-acres]: Seebohm, p. 3, for fields at Hitchin divided into half-acre strips.

Whether a strip 4 rods wide really was a day's ploughing[^day] is a separate question, and there is a medieval text which checks it. Walter of Henley's treatise on husbandry of the 13<sup>th</sup> century has a passage where he is trying to prove how much land one plough can work in a year[^walter]. He starts from the acre being 40 perches long and 4 wide, and since the king's perch is 16½ feet, the acre is 66 feet wide. To plough it, he says, you go "thirty-six times round", which is 72 furrows of a furlong each, meaning that by the time the acre is ploughed the team has walked 72 furlongs, or 9 of today's miles (about 14.5 km)[^walter-sums]. And then he says that it would be a very poor horse or ox that could not manage to walk that far in a day's work. Even then the "day" was not a fixed thing, as the day's ploughing seems to have got smaller over the centuries, from about an acre in the 10<sup>th</sup> century to seven-eighths of one for Walter and half an acre by the time of *Piers Plowman*[^day-shrank].

[^day]: Maitland, pp. 377–379, on the acre and the day's work, and Seebohm, pp. 384–386.

[^walter]: Walter of Henley, *Husbandry*, in the translation by Elizabeth Lamond, *Walter of Henley's Husbandry* (London, Longmans, Green, 1890), which is online at the [Internet Medieval Sourcebook](https://sourcebooks.fordham.edu/source/1275manors1.asp) and with notes at [Martha Carlin's site](https://sites.uwm.edu/carlin/walter-of-henleys-husbandry/). The whole of Lamond's edition is on the [Internet Archive](https://archive.org/details/walterofhenleysh00henluoft), where Walter's treatise is pp. 1–35. A later edition is Dorothea Oschinsky, *Walter of Henley and Other Treatises on Estate Management and Accounting* (Oxford, 1971), which is only available in print. It is worth knowing that the manuscript Lamond used is said to be a corrupt copy in this very passage.

[^walter-sums]: My own arithmetic. 72 × 660 feet = 47,520 feet = 9 miles. 72 furrows across 66 feet is 66 × 12 ÷ 72 = 11 inches per furrow.

[^day-shrank]: Maitland, *Domesday Book and Beyond* (1897), in the section on the acre and the day's work, citing Ælfric's ploughman, Walter of Henley, and *Piers Plowman*. Maitland also says the acre began as what a team could plough in a forenoon, after which the oxen went to pasture.

But that agreement only holds for the English pole. The pole almost certainly came first, and the acre was laid out with it, not the other way around. A rod of this length was being used to set out buildings centuries before any text describes an acre[^rod-buildings]. The acre also got bigger and smaller with whatever rod was used locally. The south of England had small acres made with rods of 12 or 15 feet and the north had large ones made with rods of 20 or 21[^acre-sizes]. And the Bavarian strip I mentioned above was the very same 40 rods by 4, but with a rod of only 10 Roman feet[^seebohm-shape], which makes it about a third of the size of an English acre[^bavarian-size]. All of which makes "40 rods by 4" look much more like a rule of thumb for laying out a day's ploughing with whatever pole you happened to have than like a measurement of what a team could actually do[^not-quarter].

[^rod-buildings]: Eric Fernie, "Anglo-Saxon Lengths: The 'Northern' System, the Perch and the Foot", *Archaeological Journal* 142 (1985), who finds a perch of about 5.03 m in the layout of buildings from the 7<sup>th</sup> to the 11<sup>th</sup> century, and calls it the only Anglo-Saxon unit of length which is actually known. The earliest English text I know of which describes the acre as 40 perches by 4 is the Composition of Yards and Perches (*Statutes of the Realm*, vol. I, p. 206), which is no earlier than the 13<sup>th</sup> century. In his later paper (Fernie (1991), p. 2) he gives the range as from the halls at Yeavering in the 7<sup>th</sup> century to Ely Cathedral in the 11<sup>th</sup>.

[^acre-sizes]: Maitland, Essay III, section 1, at notes 1261 to 1265 of the Project Gutenberg edition, with customary acres of 107 to 120 perches in Hampshire and 134 in Dorset, rods "typically" of 15 feet and sometimes 12 in the south, and rods of 20 to 21 feet in Yorkshire and Derbyshire.

[^bavarian-size]: My own arithmetic. 400 × 40 Roman feet of 295.8 mm is about 1,400 m², and an acre of 43,560 square feet is about 4,047 m², which is a ratio of 0.35.

[^not-quarter]: I did also wonder whether it could be the other way around, with the pole being the width of a quarter of a day's ploughing, but the ploughed ridges which survive as "ridge and furrow" do not support that. David Hall, *The Open Fields of England* (Oxford, 2014), gives "rood lands" of 5¼ by 220 yards and a usual ridge width of about 5 yards or more in the East Midlands, which is close to a rod, but only about 4 yards elsewhere. M. Clark, ["Selion Size and Soil Type"](https://www.bahs.org.uk/AGHR/ARTICLES/08n2a4.pdf), *Agricultural History Review* 8, finds widths anywhere from 4 to 18 yards, with 9 to 10 the most common, and follows the Orwins (*The Open Fields*, 1954) in putting the variation down to the soil.

However, "the rod" was not one length either. Ronald Zupko counted around 20 different versions of the perch in English records, ranging from 9 to 26 feet depending on whether the land being measured was forest, waste, agricultural, or town[^zupko]. There was a Dorset goad of a little over 5 yards, a 6-yard rod in Cornwall, 7 yards in Lancashire and Ireland, and 8 in Cheshire[^local-rods]; and in Kent, the *gyrd* was a cut pole of about 16 feet[^kent].

[^local-rods]: Nicholson, *Men and Measures* (1912), pp. 84–85.

[^kent]: K. P. Witney, ["Kentish Land Measurements of the Thirteenth Century"](https://www.kentarchaeology.org.uk/journal/109/kentish-land-measurements-thirteenth-century), *Archaeologia Cantiana* 109 (1991), pp. 29–39, who also finds a rod of 15 feet at Gillingham in the survey of 1284/5.

[^zupko]: Ronald Edward Zupko, "English Weights and Measures", [*Technikatörténeti Szemle* 10 (1978)](https://library.hungaricana.hu/en/view/ORSZ_KOZL_TechnTortSzle_10/?pg=210), pp. 209–221, note 13.

So why did they all share one name? I'd argue it's because the name refers to the tool and not the size. Rod, pole, perch, yard, and the French *verge* are all just words for a stick[^stick], and "a rod" meant "the measuring pole that we use around here for this kind of land". Nobody expected it to be the same length two counties over, until somebody wanted it to be (and that is the subject of the next section).

[^stick]: *Perch* is from the Latin *pertica* (a pole) and *yard* from the Old English *gyrd* (a stick or rod). Nicholson (1912), chapter V, notes that "yard", "rod", and *verge* run from 9 to 24 feet as measures.

## And the Chain?

Which brings me back to the chain I started with. A chain is 66 feet because it is 4 rods, which is the width of an acre, and that really is all there is to it.

What Gunter did in 1620[^gunter] was make a surveyor's chain of that length and divide it into 100 links[^links]. A link is therefore 7.92 inches, which is not a number anybody would choose for its own sake, but look at what it gets you. 10 chains make a furlong, and 10 square chains make an acre. A surveyor could now do all of his arithmetic in decimals and still get his answer out in acres, without a single field boundary in the country having to move[^gunter-decimal].

[^gunter-decimal]: Yes, that is a decimal system of measurement, invented by an Englishman about 170 years before the French got around to theirs. The difference is that Gunter's was built to sit on top of the units people already had, and the French one was built to replace them. That difference turns out to matter quite a lot, and it is what a later part of this series is about.

[^links]: 66 feet = 792 inches, and 792 ÷ 100 = 7.92. 10 chains are 660 feet (a furlong), and 10 square chains are 10 × 66 × 66 = 43,560 square feet (an acre).

So "a mile is 80 chains" is true, but the chain is the *youngest* unit in the entire stack, and it was specifically designed to fit on top of everything else that was already there.

<p style="text-align: center;">❦</p>

## Why 16½?

So I've tried my best to explain 2 of the 3 numbers in the definition of a mile. The 8 is a Roman count that arrived by translation, and the 40 is the length of a ploughed strip counted in rods. That leaves the rod itself, which is by far the strangest of the three. Pretty much everything else in the English system is built out of 2s, 3s, 4s, and 12s, such as 3 feet to the yard, 12 inches to the foot, 4 rods to the chain. And then there is a rod of 16 **and a half** feet. That half is not something anybody would have come up with on purpose, and the rest of this article is about where it came from.

From here on this article also changes character a bit. Everything up to this point has an explanation which most historians would sign off on. This part does not. Nobody knows for certain why the rod is 16½ feet, there are at least 10 published attempts at an answer, and they do not agree with each other. What I can do is lay out what the documents actually say, what has been measured, what each account claims, and what is wrong with each of them, and then say which one I think is right and why.

## Where Is the 16½ First Written Down?

The number first appears in a short text known as the Composition of Yards and Perches[^acre]. It says that 3 barleycorns make an inch, 12 inches make a foot, 3 feet make a yard, and 5½ yards make a perch (*quinque ulne & dimidia faciunt perticam*)[^composition-text], and then that an acre is 40 perches long and 4 wide. That is the entire content. It does not give any reason for the 5½, and it does not mention any older measure which the perch replaced or was converted from.

[^composition-text]: The Latin is from British Library, Cotton MS Claudius D 2, as printed in *Statutes of the Realm*, vol. I, pp. 206–207, with an English translation in Ruffhead's *Statutes at Large* (1765). See [Composition of Yards and Perches](https://en.wikipedia.org/wiki/Composition_of_Yards_and_Perches). Note that the Latin word is *ulna*, which is usually "ell", and that is translated as "yard" here. I have the Latin phrase from sizes.com under ["perch"](https://www.sizes.com/units/perch.htm). Ruffhead's English is "5 yards and a half make a perch".

Annoyingly, nobody knows when it was written either. *Statutes of the Realm* prints it under "statutes of uncertain date", and it was not a statute in the first place but a text which gained the force of law over time[^composition-status]. The evidence for its date is all indirect, and this is everything I have been able to find.

[^composition-status]: [Composition of Yards and Perches](https://en.wikipedia.org/wiki/Composition_of_Yards_and_Perches), and the catalogue of statutes of uncertain date in *Statutes of the Realm*, vol. I.

| Date | What it is the date of | Who says so |
|---|---|---|
| after 1150 | the first appearances of a standard perch in English sources | Blair (2013), note 19, citing Grierson (1972), pp. 13–14 and 20–21[^blair] |
| 1196–97 | iron yard-rods made and sent to the counties | the Assize of Measures and the Pipe Roll of 1197[^assize] |
| early 13<sup>th</sup> century | Grierson's date for the text itself | Huggins (1983), citing Grierson, p. 14[^huggins-1983] |
| 13<sup>th</sup> century | "many" English references to a perch of 16 or 16½ feet | Blair (2013), note 23[^blair] |
| 1266 to 1303 | Zupko's date for the text | Zupko (1977), pp. 10 and 20–21[^zupko-1977] |
| 1303 | the *Tractatus de Ponderibus et Mensuris*, which repeats the 16½ | Nicholson (1912), chapter V[^nicholson] |
| 1305 | the old citation for the text, "33 Edw. I st. 6" | *Statutes at Large*[^composition-status] |

[^blair]: John Blair, ["Grid-Planning in Anglo-Saxon Settlements: The Short Perch and the Four-Perch Module"](https://www.exeter.ac.uk/v8media/universityofexeter/collegeofhumanities/archaeology/documents/ASSAH-18_02-Blair.pdf), *Anglo-Saxon Studies in Archaeology and History* 18 (2013).

[^assize]: The text of the Assize is in Roger of Howden and its date (20 November 1196) is from the Pipe Roll of 1197. See the Magna Carta Project's [commentary on clause 35](https://magnacarta.cmp.uea.ac.uk/read/magna_carta_1215/Clause_35?com=aca).

[^huggins-1983]: P. J. Huggins, ["Saxon Building Measurements"](http://proceedings.caaconference.org/files/1983/12_Huggins_CAA_1983.pdf), in the proceedings of *Computer Applications in Archaeology* (1983). Grierson's lecture is Philip Grierson, *English Linear Measures: An Essay in Origins* (the Stenton Lecture for 1971, University of Reading, 1972), which is only available in print, and I am relying on Huggins and others for what it says.

[^zupko-1977]: Ronald Edward Zupko, *British Weights and Measures: A History from Antiquity to the Seventeenth Century* (University of Wisconsin Press, 1977), as cited in [Composition of Yards and Perches](https://en.wikipedia.org/wiki/Composition_of_Yards_and_Perches).

The safest thing to say is that it is a text of uncertain date, from somewhere between the early 13<sup>th</sup> century and 1305. What matters for the argument is not the exact year, but that it is the first time anybody states the length of the rod in feet and yards, and that when they do, it comes out with a half in it.

## Which Is Older, the English Rod or the English Foot?

To be clear about which rod and which foot I mean, since there have been plenty of both, this is about the English rod of the statute (the one which is 16½ feet long) and the English foot of the statute (the one which is 12 inches, and is today's foot of 304.8 mm). It is not about rods or feet in general, as people were measuring things with poles and with their feet long before either of these existed.

Of those two, the rod is the older. A rod of about 5.03 m (which is 16½ of today's feet to within a millimetre or two) has been found in the layout of English buildings from the 7<sup>th</sup> century to the 11<sup>th</sup>, and Eric Fernie, who is about as cautious as anybody in this field, calls it the only Anglo-Saxon unit of length whose size is actually known[^rod-buildings]. In those buildings the rod is divided into thirds and sixths, and whether it was also divided into feet is exactly the thing which is disputed[^thirds].

[^thirds]: Huggins (1983), who calls the division into thirds and sixths certain, and reports Fernie agreeing (in a private communication of November 1982) that the 5.03 m rod was in use at Yeavering. Fernie disagrees that any division into feet is needed. In his 1991 paper (p. 3) Fernie finds some grounds for a division into thirds but says there is much less evidence for sixths.

The yard and the foot it is now counted in are newer, at least as official standards. William of Malmesbury tells the story of Henry I (who reigned 1100–1135) fixing the ell by the length of his own arm, which is probably a legend but does date the idea[^malmesbury]. The first time a physical standard of length was made and sent around the country was under Richard I. The Assize of Measures of 20 November 1196 requires woollen cloth to be 2 yards wide "measured with an iron rod", and in 1197 the Exchequer spent £11 16s 6d on measures, gallons, iron rods, and weights to be sent to the counties[^assize]. And here is the important part, which is that the Assize is about corn, drink, weights, and cloth. It says nothing whatsoever about land, the perch, or the foot.

[^malmesbury]: William of Malmesbury, *Gesta Regum Anglorum*, as cited in the Magna Carta Project's commentary on clause 35. Grierson (1972), p. 4, is reported as doubting part of the story (Reguin (2012), note 55). The story is in Book V, which is the book on the reign of Henry I; there is an English translation by J. A. Giles (1847) on [Project Gutenberg](https://www.gutenberg.org/ebooks/50778).

The sequence, then, is an old rod, followed by a new royal yard, followed by somebody writing down the first as 5½ of the second.

## Were They Ever Part of the Same System?

I don't think they were, and I think this is the key to the whole thing. As far as I can tell, medieval England had two separate systems of length which had grown up for different jobs.

The first was the land system of the rod, the furlong, and the acre, which is everything from the previous section. It was made on the ground by custom, there were around 20 different local rods[^zupko], and (crucially) it never had a royal standard. There was no iron rod of 16½ feet in the Exchequer for anybody to check theirs against.

The second was the crown's system of the inch, the foot, the yard, and the ell, which was used for cloth, building, and trade. These are the only units of length which ever had physical standards[^only-standards], and those standards date from 1196–97.

[^only-standards]: Zupko (1978), note 15, p. 221.

The evidence that the two were separate is as follows:

* The Assize of 1196 regulates cloth by the yard and does not mention land at all[^assize].
* In the buildings, the rod is divided into thirds and sixths and not into feet[^thirds], and Fernie doubts whether feet and perches formed a related system in the first place[^fernie-1991].
* In Kent in 1284/5, a "foot" of land was a share of the rod and not a length. At Gillingham it was a 15<sup>th</sup> of a virgate, and at Wingham and Teynham it was a 16<sup>th</sup>[^kent]. In other words, people cut their rod into 15 or 16 "feet" locally, and never into 16½.
* Huggins, who has measured more of these buildings than anybody, says outright that the 5½ of the statute can only have come from fitting two existing units together[^huggins-1991].

[^fernie-1991]: Eric Fernie, ["Anglo-Saxon Lengths and the Evidence of the Buildings"](https://archaeologydataservice.ac.uk/catalogue/adsdata/arch-769-1/dissemination/pdf/vol35/35_001_005.pdf), *Medieval Archaeology* 35 (1991), pp. 1–5.

[^huggins-1991]: P. J. Huggins, ["Anglo-Saxon Timber Building Measurements: Recent Results"](https://archaeologydataservice.ac.uk/catalogue/adsdata/arch-769-1/dissemination/pdf/vol35/35_006_028.pdf), *Medieval Archaeology* 35 (1991), pp. 6–28, at pp. 20–22 and 26. His own particular account of which two units is disputed (see below), but this sentence is not.

If that is right, then the Composition is the moment the two were joined. It states the land units in the crown's units for the first time, and the rod did not change in the slightest. The law simply wrote down what the rod already was, measured with the king's yard. And if you measure one thing with a ruler it was not made from, you should not expect a round number.

This is exactly what happened with the *stadium* earlier, where 600 Greek feet became 625 Roman feet[^stadion]. The difference is that with the *stadium* we know what the round number was to begin with, and with the rod nobody wrote it down. Which leaves two questions, and they are separate ones. What is the foot, if the rod was not made from it? And what was the rod made from?

## What Is the Foot, Then?

The first thing to say is that the foot of the statute is not actually a foot. It is defined in two ways, and neither of them involves anybody's feet. Built up from below, it is 12 inches of 3 barleycorns each[^acre], where the inch is a thumb (a Scottish assize of about the same period measures the inch by the thumb of a "middling man" at the root of the nail)[^thumb]. Built down from above, it is a third of the yard, and one version of the Composition even defines the inch as a 36<sup>th</sup> part of the king's iron yard[^liber-horn]. Either way the foot is just a name for 12 thumbs or a third of an arm.

[^thumb]: The Assize attributed to David I, of which the earliest manuscript is from the time of Robert the Bruce, measures by the thumbs of 3 men (a big one, a middling one, and a small one) and stands by the middling one, or else by 3 barleycorns. See R. W. Cochran-Patrick, [*Mediaeval Scotland*](https://electricscotland.com/history/mediaeval/chapter08.htm) (1892), chapter VIII, who gives it as "the length of the thumb of a man of middle stature, measuring to the root of the nail".

[^liber-horn]: The variant is in the *Liber Horn* of the City of London, and is printed in *Statutes of the Realm*. In translation it says that "the iron yard of our Lord the King containeth 3 feet and no more", that "the 36th part of this yard rightly measured maketh 1 inch neither more nor less", and that 5½ yards make a perch "that is 16 feet and a half measured by the aforesaid yard". This is as quoted in [Composition of Yards and Perches](https://en.wikipedia.org/wiki/Composition_of_Yards_and_Perches), from W. Fowler, "On the Ancient Terms Applicable to the Measurement of Land", *Transactions of the Institution of Surveyors* XVI (1884), p. 276.

It is also much too long to be a foot. A real bare foot is about 10 thumbs long and not 12. The usual figure for the old "natural foot" is about 250 mm[^natural-foot], and as it happens, the rod divided by 20 is 251.5 mm, or 9.9 of today's inches. The Roman *pes* was already too long in the same way, being 16 digits or 12 *unciae*, which makes it a unit built from the hand and merely called a foot[^pes].

[^natural-foot]: Zupko (1978), note 2. My own foot is 12 inches, but I am told that this is not normal.

[^pes]: Zupko (1978), note 2. 16 digits of about 18.5 mm is 296 mm.

This also changes what the question about its length should be. If the foot is a third of the yard, then asking why the foot is as long as it is makes no sense on its own. Its length simply follows from the yard, and the real question is why the king's yard is the length that it is, to which the only answer anybody at the time gave is that it was an arm[^malmesbury]. (And the exact figure of 304.8 mm is a modern one in any case[^foot1959]. The medieval standards were only ever as accurate as the iron they were cut from.)

It is tempting to compare it with the Roman foot of about 296 mm and ask why the two differ by 3%, but that assumes the English foot was supposed to be the Roman one, and nothing says that it was. I'd argue they are about the same size for a much simpler reason, which is that they are made by the same recipe. 12 thumbs and 16 fingers are both about a foot and a bit, whoever is doing the measuring. That said, a number of people have proposed more specific origins for the English foot than "a third of an arm", and these are the ones I know of.

| Explanation | Whose | Problem |
|---|---|---|
| It is older than supposed, was in use before the Conquest, and may be independent of Rome | Fernie[^fernie-1991] | no document |
| It is a third of a royal arm's length, from the 12<sup>th</sup> century | Grierson, as reported[^huggins-1983] | Fernie thinks the foot is older than that |
| It is a 15<sup>th</sup> of a shorter rod of 4.65 m | Huggins[^huggins-1991] | that gives 310 mm, which is 5 mm too long |
| It is the perch divided by 16½, falling between a long foot and a short one | Sunley[^sunley] | circular, as it assumes the 16½ |
| It is the side of a cube holding 1,000 Roman ounces of water | Nicholson[^nicholson] | no record of anybody doing this |
| It is 128/125 of a late Roman foot, by calculation | Reguin[^reguin] | a lot of free choices |

[^sunley]: Harry Sunley, ["Romanesque Linear Measures of England and Continental Europe"](https://thebaa.org/wp-content/uploads/2014/01/v-Sunley-report.pdf), a report published by the British Archaeological Association (the copy online was posted in 2014).

[^reguin]: Olivier Reguin, ["Résolution numérique d'un problème métrologique : Le pied, la perche et l'acre d'Angleterre"](https://journals.lib.unb.ca/index.php/flor/article/view/21929), *Florilegium* 29 (2012), pp. 229–246. It is in French, with an English abstract.

For the purposes of the mile, it does not matter which of these is right. What matters is that the foot comes from thumbs and arms, the rod does not come from the foot, and 16½ is what you get when one is used to measure the other.

## Why Was the Pole That Long?

This is the real question, and I want to be honest about it before going through the candidates. **The answer may simply be that somebody cut a pole and other people copied it.** A goad, a spear, or a sapling is "about this long" because of the job it does, and a tool does not need to be a count of anything. At the start I said I would keep asking why until the answer was a person, a tool, or a field. This might be the point where the answer is a person and a tool, and if that is the case then there is nothing further to find.

However, I do think it is worth looking for a count, and the reason is the principle which has been behind this entire article. People lay things out in round numbers. We have already seen 1,000 paces to the Roman mile, 8 *stadia* to the mile, 600 Greek feet to the *stadion*, 40 rods to the furlong, and 4 roods to the acre. **A number which is not round is a number which nobody chose**, and that is precisely why 16½ has to be a seam between two systems. By the same logic, if the rod was ever counted out in something, it will have been a round number of that something.

The danger with looking for round numbers is that you will always find one, and Fernie gives two rules for not fooling yourself[^fernie-rules]. The first is to work from real measurements of real buildings and not from plans, and to never rely on a single building. The second is to only accept a unit if it is documented somewhere other than in the measurements you are trying to explain. That second rule is the one which catches most hypotheses, because if you allow yourself to invent a unit of whatever length you like, then every measurement in the world is a round number of something.

[^fernie-rules]: Fernie (1991), pp. 1–2.

And there is a further problem which is specific to this pole, which is that round numbers are cheap. The same 5.03 m divides cleanly into at least 6 plausible units of the human body.

| Count | Unit | Length (mm) | Length (inches) | Is the unit documented? |
|---|---|---|---|---|
| 3 | a man's height, or his arm-span | 1,676 | 66.0 | no |
| 6 | an arm (a short ell) | 838 | 33.0 | not at this length in England |
| 15 | a "hand-foot" (*manupes*) | 335.3 | 13.2 | the word is, the length is disputed |
| 18 | a short or shod foot | 279.4 | 11.0 | measured in buildings, disputed |
| 20 | a bare foot | 251.5 | 9.9 | as the "natural foot", not as a standard |
| 30 | a shaftment (a fist with the thumb out) | 167.6 | 6.6 | the word is |

All of the arithmetic there is mine[^pole-sums]. Since the parts of the body are roughly proportional to each other, these are less 6 rival theories than they are one pole, about 3 men long, described in 6 different ways. Which is probably why every school of metrologists has managed to find its own favourite foot in it. With that warning in place, these are the candidates which I think are worth taking seriously.

[^pole-sums]: 16½ feet is 5,029.2 mm. Divided by 3, 6, 15, 18, 20, and 30, that is 1,676.4, 838.2, 335.28, 279.4, 251.46, and 167.64 mm.

### 6 Arms or 3 Spans

**The claim** is that the pole is 6 arm-lengths (or 3 full arm-spans) of an ordinary man.

**For it**, 6 ells to the rod is a pattern and not a one-off. A Scottish legal text gives the rood of land in the baronies as 6 ells[^scots-rood], and Nicholson lists the French *perche* as 6 ells as well, and the Cheshire rod of 8 yards as 4 fathoms[^nicholson-ells]. Rods were made out of arms and spans elsewhere, and it would be strange if the English one was the exception. It is also the only one of the candidates which matches how the rod was actually divided in the buildings, which is into thirds and sixths[^thirds]. And a man's arm-span is about the same as his height, meaning that 3 spans of 1,676 mm describes a man of about 5 feet 6 inches (1.68 m), which is a perfectly ordinary size.

[^scots-rood]: *The Acts of the Parliaments of Scotland*, vol. I, p. 751 (*Fragmenta Collecta*, no. 15). The rood in the baronies is 6 ells, "that is" 18 feet "off a mydlyn mane", and in the burghs it is 20 feet measured by a middling man. The text is undated. Cochran-Patrick, [*Mediaeval Scotland*](https://electricscotland.com/history/mediaeval/chapter08.htm) (1892), chapter VIII, calls it the earliest legislative enactment on measures which is preserved for Scotland.

[^nicholson-ells]: Nicholson (1912), pp. 84–86.

**Against it**, no English text ever calls the rod 6 ells, an ell of 33 inches is not attested in England, and the proportions of the body are loose enough to fit almost anything.

There is one consequence of this which I cannot resist pointing out, although to be clear, it is my own arithmetic and no source says it. 6 arms of 33 inches and 5½ arms of 36 inches are the same 198 inches[^arms-sums]. If the rod was 6 of an ordinary man's arms, and the king's iron yard was a longer arm (which is what the story about Henry I claims it was[^malmesbury]), then the 5½ of the Composition[^acre] is nothing more than 6 of one man's arms counted in another's.

[^arms-sums]: 6 × 33 = 198 and 5½ × 36 = 198, and 198 inches is 16½ feet. The 33 inches is the rod divided by 6, from the table above.

### 20 Feet

**The claim** is that the pole was 20 actual feet, paced out heel to toe. This is usually credited to Philip Grierson[^grierson-20].

[^grierson-20]: R. D. Connor, *The Weights and Measures of England* (HMSO, 1987), chapter 3, p. 39, as reported on sizes.com under ["perch"](https://www.sizes.com/units/perch.htm). Both Connor and Grierson are only available in print, and I am relying on that report of them.

**For it**, 20 is as round as a number gets if you count in scores, and English measures are full of 20s (shillings to the pound, pennyweights to the ounce, hundredweights to the ton). The same Scottish text gives the rood within a burgh as 20 feet "measured by a middling man"[^scots-rood]. And the foot it produces, at 251.5 mm, is the natural foot[^natural-foot].

**Against it**, there are 3 problems. The Scottish text's own "feet of a middling man" are not bare feet, since it equates 18 of them with 6 ells, which makes each of them about 12.3 inches[^scots-sums]. That text supports the middling man and the number 20, but not the 250 mm foot. Secondly, a foot of 251.5 mm belongs to a man of about 1.64 to 1.68 m, and the skeletons say that English men of around 1000 to 1100 averaged about 1.72 m[^heights]. That is not fatal (it only takes one man to pace it out once), but it does mean you cannot lean on people having been smaller. And thirdly, 20 does not divide by 3, and the buildings show the rod in thirds and sixths.

[^scots-sums]: My own arithmetic. 6 Scottish ells of 37 inches are 222 inches, and 222 ÷ 18 = 12.33 inches, or 313 mm.

[^heights]: Gregori Galofré-Vilà, Andrew Hinde, and Aravinda Meera Guntupalli, ["Heights across the Last 2,000 Years in England"](https://eprints.soton.ac.uk/418382/), *Research in Economic History* 34 (2018), pp. 67–98, which works from the femurs of excavated skeletons. The University of Oxford's [summary of it](https://www.ox.ac.uk/news/2017-04-18-highs-and-lows-englishman%E2%80%99s-average-height-over-2000-years-0) gives 172 cm by the end of the early medieval period and 173 cm in the 1100s.

### 18 Feet

**The claim** is that the pole was 18 feet of about 11 modern-inches (279.4 mm), which is about the length of a foot with a thin medieval shoe on it.

**For it**, the Scottish text says so in words, as 18 feet of a middling man[^scots-rood]. 18 divides into thirds and sixths. And a foot of about 280 mm has actually been measured, at Jarrow by Bettess[^bettess] and in Norman stonework by Sunley[^sunley].

[^bettess]: F. Bettess, "The Anglo-Saxon Foot: A Computerized Assessment", *Medieval Archaeology* 35 (1991), pp. 44–50, who finds a foot of 280 mm from 11 dimensions at Jarrow.

**Against it**, Fernie does not accept the 280 mm foot as an Anglo-Saxon standard[^fernie-1991], and 18 is only a round number because it is 6 times 3. I'd argue this is really the first candidate again, with each of the 6 arms counted as 3 feet, which is exactly how the Scottish text puts it (6 ells, i.e 18 feet).

### Why a "Middling Man"?

One thing which all three of those have in common is whose body is being used. It is not the king's. The Scottish rood is measured by a middling man[^scots-rood], the Scottish inch by the thumb of the middling one out of 3 men[^thumb], and a German surveying manual of 1535 says to make a rood by lining up the feet of the first 16 men to come out of church on a Sunday[^kobel].

[^kobel]: Jacob Köbel, *Geometrei* (1535), which has a well-known woodcut of it. This is German practice and not English law, and Alan Chace calls the English versions of the story folklore, as reported by [John Baez](https://math.ucr.edu/home/baez/inches.html).

I think the reason is a practical one. A local standard has to be something you can remake locally, and a village can find a middling man any day of the week, whereas it cannot borrow the king. A royal body only becomes a usable standard once it can be copied in iron and sent out, which is exactly what happened in 1197 and not before. The rod is any middling man. The yard is the king's iron. And 5½ is where the two of them meet.

## What Are the Other Accounts?

Those are the candidates for what the pole was. There is a second group of accounts which try to explain the 16½ itself in some other way, and since most of the popular explanations come from one of them, they each need going through.

### 16 Feet of a Slightly Longer Foot

**The claim**, from Nicholson in 1912, is that the rod is a north German *Ruthe* of 16 feet, brought over by the Saxons or the Danes and later restated in the king's foot[^nicholson].

**For it**, 16 Rhineland feet of 313.9 mm come to 5.023 m, which is within about 6 mm of the rod[^rhineland-sums]. And a rod of 16 feet is properly documented in England, at Battle Abbey (*pertica vero xvi pedes*)[^battle] and as the usual size of the Kentish *gyrd*[^kent].

[^rhineland-sums]: 16 × 313.9 mm = 5,023 mm, against 5,029.2 mm. Nicholson's own figure is 16 feet 5.7 inches.

[^battle]: Nicholson (1912), p. 86, and Reguin (2012), p. 232, both from the Chronicle of Battle Abbey.

**Against it**, the Rhineland foot is only known as a precise standard from the early 17<sup>th</sup> century[^rhineland-date], and Fernie points out that it fits neither of the rods found in English buildings very well[^fernie-1991]. I think the documented 16-foot perches are much better explained by the Kentish evidence above, where 16 was a way of sharing out the rod.

[^rhineland-date]: The Rhineland system was the one used by Willebrord Snellius of Leiden for his surveys of 1615 and 1621, and its foot was 313.9 mm (31.39465 cm); see the Royal Netherlands Academy's page on [units of length](https://dwc.knaw.nl/en/?p=285). Fernie (1991), p. 3, uses 313.5 mm.

### 15 "Northern" Feet

This is by far the most repeated account, and it is the least well sourced of all of them.

**The claim** is that the rod was 15 feet of a long "northern" or "Saxon" foot of 13.2 inches (335.3 mm), and that the statute foot is 10/11 of that older foot. It is where the "4,800 Saxon feet" version of the mile comes from[^pop-saxon].

**For it**, the arithmetic is exact. 15 × 13.2 inches is 198 inches, which is 16½ feet. And a unit of about 335 mm is real enough. Petrie found English building feet averaging 13.22 inches[^petrie-foot], Huggins has his *manupes*[^huggins-1983], Sunley measured a "longer foot" of about 335 mm in early stonework[^sunley], and the word *manupes* does appear in a Close Roll of Henry III, where a woodland perch is 24 or 25 of them[^manupes].

[^petrie-foot]: W. M. Flinders Petrie, "Weights and Measures", *Encyclopaedia Britannica*, 11<sup>th</sup> edition (1911), vol. 28, p. 481. Petrie called this foot "Belgic", and not "Saxon".

[^manupes]: Reguin (2012), citing Connor (1987), pp. 45–46.

**Against it**, what is not attested anywhere is the story around the number. Fernie's verdict is that there is no adequate documentary basis for Petrie's "Northern" system at all, and too little evidence that such a foot was in general use in England[^rod-buildings]. The Composition does not mention any older foot. And if you follow the footnotes of the people who repeat it, they just stop. Zupko says only that the North German foot "has been calibrated" at 13.2 inches and cites nobody[^zupko-n7], and Huggins notes that it was Skinner who first tied that foot to 15 per rod, without any argument or references[^huggins-1983].

[^zupko-n7]: Zupko (1978), note 7, p. 219. His only pointer is to his own earlier books.

To be clear about what I am and am not saying, the ratio of 10/11 is real, because 15 × 13.2 = 16½ × 12. What there is no evidence for is that anybody ever shortened anything. Two different units divided the same pole, and the 12-inch one became the statute foot.

### A Compromise Between 15 and 18

**The claim** is that the same pole was 15 long feet to some people and 18 short feet to others, and that 16½ splits the difference. It goes back through Zupko, Skinner, Petrie, and Maitland to Sir Frederick Pollock in 1896[^compromise-lineage].

[^compromise-lineage]: Reguin (2012), note 14, who gives the chain as Pollock (1896), Maitland (1897), p. 374, Petrie, p. 481, Skinner (1967), pp. 91–95, and Zupko.

**For it**, Sunley has actually measured both feet. From about 3,600 measurements at 54 Anglo-Norman sites he gets a longer foot near 335 mm and a shorter one near 280 mm, which are a 15<sup>th</sup> and an 18<sup>th</sup> of the perch to within 1%[^sunley].

**Against it**, 16½ is the midpoint of the two *counts* (15 and 18) and not of the two lengths, which is a very odd thing to compromise on. Nicholson says he knew of no measure which had ever been fixed as the mean of two others[^nicholson]. And Sunley's own paper describes itself as a progress report.

### Two Rods

**The claim**, from Huggins, is that England had a short rod of about 4.65 m as well as the long one of 5.03 m, that our foot and yard belong to the short rod, and that our perch is the long one[^huggins-1991]. A yard of the short system would be 0.93 m, and 5.03 ÷ 0.93 = 5.41, which was then "rounded up" to 5½.

**For it**, John Blair has since found a short perch of about 4.6 m in the grid plans of settlements from about 600 to 1020[^blair].

**Against it**, Fernie rejected it in the very same volume, on the grounds that a yard of 930 mm is 16 mm too long and that no English document knows of a rod of 4.65 m[^fernie-1991]. Bettess criticizes the rounding rules which make the fit look as good as it does[^bettess], and the Marshalls, looking at 247 buildings, find only broad clusters of sizes and not precise rods[^marshalls]. Blair himself says that there is no direct evidence from before the Conquest for the rod being reckoned as either 15 feet or 16½.

[^marshalls]: Anne Marshall and Garry Marshall, "A Survey and Analysis of the Buildings of Early and Middle Anglo-Saxon England", *Medieval Archaeology* 35 (1991), pp. 29–43 ([DOI](https://doi.org/10.5284/1071791)).

### 17 Roman Feet

**The claim**, from Peter Kidson, is that the rod is 17 Roman feet. 17 × 295.8 mm is 5.029 m, which is astonishingly close[^kidson].

[^kidson]: Peter Kidson, "A Metrological Investigation", *Journal of the Warburg and Courtauld Institutes* 53 (1990), pp. 71–97, as reported by Fernie (1991), p. 4. The arithmetic is mine. I have not read Kidson's paper itself.

**Against it**, 17 is about the least round number there is, and Fernie finds it hard to explain how it would have got to England. If the rod is already there at Yeavering before the Roman mission of 597, then it is a Germanic unit and not something brought by missionaries[^fernie-1991].

### A Calculated Conversion

**The claim**, from Reguin in 2012, is completely different in kind from all of the others. He argues that the English perch, foot, and acre did not grow out of farming custom at all, but were fixed by authority, for fiscal reasons, by calculation, in the 12<sup>th</sup> century (he suggests under Henry II), starting from a Carolingian perch of 24 feet[^reguin].

**For it**, his foot comes out at 304.9 mm, and he is right that the 40 by 4 acre is Carolingian[^seebohm-shape].

**Against it**, the calculation has a lot of free choices of foot and of ratio in it, which is exactly what Fernie's second rule warns about. It also has to explain away a rod which is in the ground 500 years before Henry II. I mention it at some length because it is the only account which says that the 16½ was *designed*, and I will be coming back to that way of looking at things later in this series.

### The Folk Explanations

For completeness, the rod has also been said to be the length of the ox-goad (which is a tradition, and probably true of rods in general, but explains nothing about the number), the left feet of 16 men outside a church (which is Köbel again[^kobel]), and the length of a lance (which Nicholson considered and rejected[^nicholson]).

## What About Arnold's 600 "Feet"?

I said I would come back to this. The sentence in Arnold which gives the furlong as 38 perches less 2 feet (which is 625 feet) also gives it as "VIC foote by fife score to the C", i.e. 600 feet, counting 5 score to the hundred[^arnold]. Those two cannot both be right if they are the same feet, as they differ by 25, and this is the nearest thing there is to a document for the "northern foot". (The "five score to the hundred" is only there to say that he means an ordinary hundred of 100 and not the "long hundred" of 120, which was still in use for counting some things.)

There are two ways to read it. If the feet are today's, then 600 of them is 182.9 m, which is within 2 m of the Roman *stadium* at 184.9 m, and Arnold is simply repeating the Roman mile in round English numbers. If the feet are 13.2 inches, then 600 of them is 201.2 m, which is the farmer's furlong exactly, and Arnold is recording a memory of the furlong as 600 long feet, which is Petrie's reading[^petrie].

I lean towards the first, for the simple reason that everything else in Arnold's table is in the ordinary foot (he gives the perch as 16½ of them), and I have not found anybody who has produced a second document for the other reading. But I do not think it can be settled from Arnold alone.

## So Why Is a Mile 5,280 Feet?

After all of that, the answer to the question in the title turns out not to be one answer. It is 8 × 40 × 16½, and each of those numbers comes from somewhere different. The 8 comes from the Romans, by way of people translating *stadium* as "furlong". The 40 comes from ploughing, as a furlong was the length of a furrow and that was reckoned as 40 rods. And the 16½ comes from the rod being older than the foot and never having been made from it in the first place, which is why it has a half in it when somebody writes it down in feet. None of those 3 things had anything to do with the other 2, and the Act of 1593 which finally put them together[^1593] was not even about measurement.

That is about as much as I think can be said with any real confidence. Everything else about the rod is my own reading of the evidence, and I want to be clear that it is a reading and not a result. I think the rod and the foot belonged to two different systems (one for land, and one for the crown's cloth and trade), and that the 16½ is simply what you get from measuring one with the other. I don't know why the pole was the length that it was, and I suspect that nobody ever will, since it may well be that somebody just cut one. If it was a count of something, then my guess would be 6 arms of an ordinary man (which is also 3 of his spans and 18 of his feet), with 20 bare feet being the only other one I'd take seriously.

As for the rest of the accounts, I think the 15 and 16 "feet" that other people have found in the rod are local ways of dividing it up and not older units. I don't think the compromise or the two rods are needed to explain anything that is not already explained. And I have not seen any evidence at all that a "northern foot" was ever shortened by anybody, even though the arithmetic for it works out perfectly, which I suspect is exactly why it keeps getting repeated.

Which brings me back to the gripe I started with. The explanations which stop at the chain or at the furlong are not wrong. They just never get as far as the part which is actually interesting.

## What Is Still Not Known?

I would rather list these than leave them implied:

* What the pole was originally a count of, if it was a count of anything.
* Why the king's yard was the length that it was, and therefore why the English foot (as a third of it) came out at about 305 mm. To be clear, the exact figure of 304.8 mm is the modern definition from 1959[^foot1959] and is not the mystery. The mystery is why the medieval standard was roughly that size in the first place.
* When the Composition was written.
* How long a medieval English mile "really" was, and where the long mile of about 10 furlongs came from.
* Which foot Arnold meant by his 600.
* Why a day's ploughing was laid out as 4 rods wide and not some other number.

If you know of a source for any of these which I have missed, I would honestly like to hear about it.

## What Comes Next?

I started this article just wanting to answer the question in the title properly, mostly because I was fed up with seeing it answered badly. But the more I dug into it, the more I kept running into the same kind of thing happening over and over again, and that is what the rest of this series is going to be about.

The thing which has stuck with me the most is the rod. I had always assumed that "a rod" was a length, and it turns out that for most of its history it was nothing of the sort. It was whatever pole a particular place used for a particular kind of land, anywhere from 9 feet to 26, all under the one name[^zupko], and nobody at the time seems to have thought that this was a problem which needed solving. The rod is not special in that regard either. A stone was a different weight depending on whether you were weighing glass, wax, lead, or wool[^next-stone]. A gallon was a different size depending on whether it had wine, ale, or corn in it[^next-gallon]. Even the pound was not one thing, as the Act of 1824 still has to define two of them[^1824].

[^next-stone]: A statute of about 1300 gives a stone of 5 pounds for glass, 8 for wax, 12 for lead, and 12½ (the London stone) for wool. See [Stone (unit)](https://en.wikipedia.org/wiki/Stone_(unit)) and sizes.com under ["sack"](https://www.sizes.com/units/sack.htm).

[^next-gallon]: The wine gallon was 231 cubic inches, the ale gallon 282, and the corn gallon about 270. See sizes.com under ["English ale gallon"](https://www.sizes.com/units/gallon_english_ale.htm) and ["corn gallon"](https://www.sizes.com/units/gallon_winchester.htm).

The next part in this series is about those units, and about why a system in which the same word means a different amount depending on who is using it is not nearly as mad as it first sounds. (It also involves a horse.)

And to repeat what I said at the start, none of this is an argument for or against any particular set of units. I will happily use whatever is in front of me. What I am interested in is where these things actually come from, because I think it says something about a lot more than just measurement, and it is going to take me a few more articles to get there.
