---
{
	"title": "What Makes Something a Quantity?",
	"description": "An open enquiry into the nature of measurement and human preferences",
	"slug": "what-makes-something-a-quantity",
	"author": "Ginger Bill",
	"date": "2026-12-23",
	"categories": [
		"philosophy",
		"metrology",
		"economics"
	],
	"image": "/images/what-makes-something-a-quantity.jpg",
	"image_alt": "Order does not imply magnitude, written in white with an orange crossed-out implication arrow over Johannes Vermeer’s painting Woman Holding a Balance."
}
---

Dear Philosophers, Microeconomists, & Metrologists,

I have been trying to find answers to a few related questions for quite some time now. Considering the variety of backgrounds of the people who read my articles, I thought I might as well ask here.

For those of you who would prefer to get straight to the point, I have [listed the questions at the end](#questions).

## What Makes Something Quantitative?

I have very little difficulty understanding what somebody means when they tell me that one piece of wood is twice as long as another[^precision]. What I have had a lot more difficulty trying to understand is what it is about length in the first place which allows me to make such a statement.

[^precision]: I could measure the same piece of wood a dozen times with a badly calibrated rule and get precisely the same wrong answer each time. See the distinction between [precision](https://jcgm.bipm.org/vim/en/2.15.html), [error](https://jcgm.bipm.org/vim/en/2.16.html), and [uncertainty](https://jcgm.bipm.org/vim/en/2.26.html) in the *International Vocabulary of Metrology*.

Suppose I asked you which pigment had been used in a particular painting. You could give me a perfectly good answer to that question without telling me how much of the pigment had been used. Both questions concern physical properties of the painting. I could even give each of the pigments a number if I wanted to.

Now all I have done in numbering the pigments is classify them. What about properties which admit of degrees? I could tell you which of two patches of paint looked the redder to me. What else would I have to be able to tell you before I could say _how much_ redder one looked than the other?

Suppose you gave me another two patches of paint and I told you that there was a greater difference in redness between the first two than between the last two. This time I have put the *differences* in order. Under what circumstances, if any, could you work out *how much* redder one patch looked to me than another by asking me a whole series of questions of this sort?

## Does a Preference Have a Magnitude?

One of the reasons I started looking into this in the first place was that I was trying to understand something quite fundamental to microeconomics.

Suppose I told you that I preferred apples to bananas. If I were feeling particularly mathematical I could write the following, where A and B stand for apples and bananas respectively.

<div>$$
A \succ B
$$</div>

All I mean by \\(A \succ B\\) is that I strictly prefer A to B. I could also tell you that I prefer bananas to coconuts (C) and apples to coconuts. You may have wondered why I bothered telling you the last bit. Had I already told you that my preferences were *transitive*, I could have saved myself the trouble.

<div>$$
(A \succ B \land B \succ C) \Rightarrow A \succ C
$$</div>

Had I left it at the first two comparisons, what grounds would you have had for assuming that my preferences were transitive[^transitivity]? As it happens, I have told you which I prefer out of every pair, so you can put all three in order without having to make that assumption. So far all I have given you is an *ordinal* ranking of the fruit.

[^transitivity]: I would consider myself irrational if, under identical circumstances, I strictly preferred A to B, B to C, and C to A. Whether my preferences *ought* to be transitive and whether they actually *are* transitive are two entirely different questions.

Now suppose I told you that I preferred apples to bananas more strongly than I preferred bananas to coconuts. I could just as easily have told you it was the other way round without having to change the order of the fruit. So what extra information have I given you?

Previously I was comparing apples with bananas and bananas with coconuts. This time I am comparing my *preference* for apples over bananas with my *preference* for bananas over coconuts. If I use \\(\succ_s\\) to mean "is a stronger preference than", I could write what I have just told you as follows.

<div>$$
(A,B) \succ_s (B,C)
$$</div>

Have I done anything more than put two of my preferences in order? And if I can tell you which of the two is the stronger, does it follow that either of them possesses a *magnitude*?

I am only asking about my own preferences here. I have enough difficulty trying to understand what it would mean to compare the strengths of two of my preferences without having to compare either of them with yours[^interpersonal].

[^interpersonal]: Even granting each of us a cardinal *intrapersonal* utility scale, what reason have I to believe that a unit on my scale corresponds to a unit on yours? See Amartya Sen, [*Interpersonal Comparisons of Welfare* (1979)](https://www.sciencedirect.com/science/chapter/edited-volume/abs/pii/B9780121188504500163).

Suppose you had convinced me that the strength of my preference for apples over bananas was indeed a quantity. I would still have another question. Why should I be able to arrive at that quantity by assigning a number to the apple, assigning another number to the banana, and *subtracting one from the other*[^phelps-brown]?

[^phelps-brown]: E. H. Phelps Brown raised this objection [in 1934](https://doi.org/10.2307/2967552), pp. 67–69. His suggestion of using [words instead of numbers](https://hope.econ.duke.edu/sites/hope.econ.duke.edu/files/Moscati_How_Cardinal_Utility_%20FINAL_July%202013.pdf#page=13) makes it a lot less tempting to add them together.

Consider what I would be committing myself to if I said I could do this for every pair using the same three numbers throughout. If the strength of my preference for A over B were \\(u(A)-u(B)\\), and that for B over C were \\(u(B)-u(C)\\), what would happen if I added the two together?

<div>$$
[u(A) - u(B)] + [u(B) - u(C)] = u(A) - u(C)
$$</div>

I know why the two bananas cancel out. What I would like to know is why the strength of my preference for apples over coconuts ought to be the *sum*[^samuelson] of the strengths of the other two preferences[^suppes-winet].

[^samuelson]: Paul Samuelson makes this assumption explicit in [equation (15), p. 68 (1938)](https://doi.org/10.2307/2967540), and questions how plausible it is on p. 70.

[^suppes-winet]: See also [Patrick Suppes and Muriel Winet (1955)](https://suppescorpus.stanford.edu/sites/g/files/sbiybj32751/files/media/file/an_axiomatization_utility_based_notion_of_utility_differences_11_1.pdf) for an axiomatization of utility in terms of utility differences. What grounds have I for believing that my preferences satisfy those axioms?

Let us assume considerably less for the sake of argument. All I ask of the numbers you assign to the fruit is that they put the fruit in the order I gave you earlier and that the larger of the two arithmetic differences corresponds to the stronger of the two preferences. Which of the following would you have given me?

<div>$$
\begin{array}{c|rrr}
  & A & B & C \\ \hline
u & 3 & 1 & 0 \\
v & 10 & 1 & 0
\end{array}
$$</div>

Both sets of numbers satisfy everything I have told you so far. They even give me the same ordering of *all the differences* between the numbers. Yet in the first row the difference between A and B is twice that between B and C, whilst in the second it is nine times as much.

Now if all you wanted to know was which of the three I would pick given the choice, why would you even care which row you used? Provided I pick the fruit I prefer, an *ordinal* utility function is perfectly adequate for the job. But if you wanted to know whether I preferred apples to bananas *twice as much*[^strength] as I preferred bananas to coconuts, what have I told you which would allow you to pick one row over the other?

[^strength]: For an example of where this matters, see [Abdellaoui, Barrios, and Wakker (2007), §5.2](https://personal.eur.nl/wakker/pdfspubld/07.1mocawa.pdf#page=10). Their strength-of-preference method assumes that if I judge two preferences to be equally strong, the corresponding differences in utility are equal.

It might seem that my problem here is that I have too many rows to choose from. Can I always come up with even *one* such row?

Let us start again, this time with apples, bananas, coconuts, and dates (D), in that order of preference. Suppose I also told you the following[^gerasimou].

[^gerasimou]: I have taken the two comparisons needed here from Georgios Gerasimou, [*Simple Preference Intensity Comparisons* (2021), Example 1, pp. 7–8](https://georgiosgerasimou.com/_static/paper-INTENSITY.pdf#page=7). He gives the full ordering of all six pairs.

<div>$$
\begin{aligned}
(A,B) &\succ_s (C,D) \\
(B,D) &\succ_s (A,C)
\end{aligned}
$$</div>

Try assigning a number to each fruit. Take the inequality you need for the first comparison and add \\(u(B)-u(C)\\) to both sides.

<div>$$
\begin{gathered}
u(A)-u(B) > u(C)-u(D) \\
\Downarrow \\
u(A)-u(C) > u(B)-u(D)
\end{gathered}
$$</div>

You have just "proved" that I prefer apples to coconuts more strongly than I prefer bananas to dates. I explicitly told you it was the other way round. How would you go about showing that I had contradicted myself without first assuming that you could represent the strengths of my preferences by subtraction?

Gerasimou has no difficulty numbering the six *pairs* of fruit from 1 to 6 in order of increasing strength. In his example he gives 2 to my preference for apples over bananas and 1 to my preference for coconuts over dates. Did I tell you that the first preference was *twice* as strong as the second?

Have I demonstrated that these preferences cannot possess a magnitude? No. All I have shown is that I cannot assign a number to each of the four *fruit* and get that same ordering by subtracting one number from another.

I am familiar with a few of the representation theorems concerning utility[^debreu][^vnm][^hosoya]. Given a particular set of axioms, I can follow how you arrive at the conclusion. What I am having difficulty finding out is what grounds I have for believing that my preferences satisfy those particular axioms to begin with.

[^debreu]: For ordinal utility, see Gérard Debreu, [*Theory of Value*, §4.6](https://cowles.yale.edu/sites/default/files/2022-09/m17-all.pdf#page=68).

[^vnm]: For preferences over lotteries, see the [von Neumann–Morgenstern representation theorem](https://plato.stanford.edu/entries/decision-theory/#VNMRepThe) (§2.3).

[^hosoya]: For comparisons of improvements, see [Yuhki Hosoya on Alt's system, §2.2](https://arxiv.org/pdf/2304.09973#page=5). The theorem assumes, amongst other things, a path-connected space of alternatives. A finite discrete set with more than one element cannot be path-connected.

Suppose I strictly prefer the first of two offers. Is it necessarily the case that I would still strictly prefer the first provided the changes you made to either offer were sufficiently small? Or could there be a pair of offers for which an arbitrarily small change would be enough to reverse my preference?

If my preferences are *continuous*[^continuity], the answer to the first question is yes. But what grounds do I have for assuming that they are continuous in the first place?

[^continuity]: You would only have to find *one* such pair of offers to rule out continuity. It does not follow that you could reverse *every* preference of mine by making an arbitrarily small change.

Now suppose you had kept a record of every purchase I had ever made. However long I had lived, you would still only have a finite number of observations. Suppose you managed to construct a continuous utility function consistent with every single one of those observations. What have you established about the continuity of my preferences, as opposed to the continuity of the function you have just constructed?[^afriat]

[^afriat]: See [Hal Varian on Afriat's theorem (1982), p. 946](https://cpb-us-e1.wpmucdn.com/sites.psu.edu/dist/c/13885/files/2014/07/Varian1982_Nonparametric-Approach-to-Demand-Analysis.pdf#page=3). In the setting of the theorem, any finite set of demand observations consistent with maximizing a locally nonsatiated utility function is also consistent with maximizing a continuous one.

Even if you could establish continuity, I would still have my original question about *cardinality*. An *ordinal* utility function can be continuous too.

## What Am I Actually Measuring?

Suppose you asked me whether I would prefer an apple or a banana. I tell you that I would prefer the apple. You then ask me whether I would prefer an apple or a banana and £5.

Are you still asking me the same question?

I can see how, by varying the amount of money offered, you might get a very good idea of how much you would have to offer me to take the banana. If that was what you wanted to find out, I would have very little to complain about.

Suppose I took the apple when you offered me a banana and £4.99, and took the banana and the money when you offered me £5. At what point during this little experiment did I demonstrate that I was indifferent[^rothbard] between the two alternatives?

[^rothbard]: Murray N. Rothbard, [*Toward a Reconstruction of Utility and Welfare Economics* (1956)](https://cdn.mises.org/Toward%20a%20Reconstruction%20of%20Utility%20and%20Welfare%20Economics_3.pdf#page=15). His conclusion about choice is stronger than the observational difficulty I am raising here.

Let me go a little further and tell you that I *strictly preferred* the apple in the first case and the banana and the money in the second. Surely there must be some amount of money in between the two at which I would be indifferent?

Well, why must there be? If you could only offer me whole pennies, what amount of money did you have in mind?

There is nothing stopping you from putting £4.995 into your model even if you cannot offer me half a penny. In fact, let us allow the amount of money in the model to take *any* real value between £4.99 and £5. Suppose you also assume that I can compare the apple with each of those offers and that my preferences remain fixed and are *continuous* as you vary the amount of money. Writing the amount alongside the fruit and using \\(\sim\\) for indifference, what can you deduce from those assumptions and the two preferences I gave you?

<div>$$
\begin{gathered}
(B,4.99) \prec (A,0) \prec (B,5) \\
\Downarrow \\
\exists m \!\in\! (4.99,5){:}\; (A,0) \sim (B,m)
\end{gathered}
$$</div>

I told you which offer I preferred at either end of the interval. When did I tell you that my preferences were continuous?

Let us try two different models. In *both* of them you can vary the amount of money continuously. It is only when you come to do the experiment that I am going to restrict you to whole pennies[^topology].

[^topology]: With the usual topology inherited from the real numbers, the amounts you can offer me in whole pennies form a *discrete* set. Each amount is isolated, so any preference relation restricted to these offers is continuous. There is no amount in this set between £4.99 and £5.

In the first model my preferences are continuous. I have put the point of indifference halfway between £4.99 and £5 for convenience. Below £4.995 I strictly prefer the apple, and above it the banana and the money.

In the second my preferences are discontinuous. I strictly prefer the apple for every offer below £5 and the banana and the money from £5 onwards. There is no point of indifference in this model.

| With the banana | First model      | Second model     |
|----------------:|------------------|------------------|
| £4.99           | Apple            | Apple            |
| £4.995          | Indifferent      | Apple            |
| £5.00           | Banana and money | Banana and money |

The only row in that table on which the two models disagree is the very one you cannot try. Assuming I take whichever I strictly prefer, you could try *every single amount* you can offer me in whole pennies and both models would predict exactly the same choices.

Now suppose you could offer me that extra halfpenny after all. You offer me the apple or the banana and £4.995, and I take the apple. If it were *you* filling in the table and all you were recording was what I actually did, what would I have had to do for you to write "Indifferent" in that middle row?

I could of course have *told* you that I was indifferent, and you might have every reason to believe me.

Let \\(P\\) mean that I strictly preferred the apple to the banana and £4.995, and \\(I\\) that I was indifferent between the two offers. Suppose you know that I can compare the offers, that I always take whichever I strictly prefer, and that in the event of a tie I could take either[^volition][^edwards-reid]. I shall write \\(K_E P\\) for "you know that \\(P\\) given the evidence \\(E\\)". In this case the only evidence you have is that I took the apple.

[^volition]: Whether an act of volition necessarily entails a preference, whether a preference determines an act of volition, and whether one can freely choose between alternatives to which one is genuinely indifferent are quite different questions. I am not attempting to settle any of them here. My concern is what one can establish about a person's preferences from observing their actions.

[^edwards-reid]: Compare Jonathan Edwards on choosing a square on a chessboard in [*Freedom of the Will*, II.VI](https://ccel.org/ccel/edwards/will/will.iii.vi.html) with Thomas Reid on choosing which coin to spend in [*Essays on the Active Powers of Man*, IV.IV](https://upload.wikimedia.org/wikipedia/commons/7/72/The_works_of_Thomas_Reid%2C_D._D._now_fully_collected%2C_with_selections_from_his_unpublished_letters_%28IA_worksofthomasrei02reid%29.pdf#page=109).

<div>$$
K_E(P \lor I) \;\not\models\; K_E P \lor K_E I
$$</div>

You know that I either strictly preferred the apple or was indifferent, but you cannot tell which from my choice alone. According to the first model I *could* have taken the apple. According to the second I *would* have taken it.

Had I taken the banana and £4.995 instead, you could have ruled out the second model. Would that have established my indifference? Who said those were the only two models you could have come up with? I might well have *strictly preferred* the banana and the money.

What if I took neither? Well, you have just given me a third option. I could prefer it to both and still have a very definite preference for the apple over the banana and £4.995.

## Could You Establish Indifference Indirectly?

Why bother offering me *precisely* £4.995? Why could you not find out by offering me slightly more and slightly less?

For one thing, how would you establish that my preferences had remained the same[^constancy] from one offer to the next? I might even have had to give the matter some thought before making up my mind. Did I have a preference for one over the other before you asked me?

[^constancy]: See Rothbard on Samuelson in [the same essay](https://mises.org/online-book/freedom-and-free-enterprise-essays-honor-ludwig-von-mises/xvii-toward-reconstruction-utility-and-welfare-economics-murray-n-rothbard). Consistency at an instant and constancy over time are different assumptions.

Let us grant that my preferences have remained the same and are continuous. Go back to the first model and move the point of indifference from £4.995 to £4.996. As long as you offer me whole pennies you will get exactly the same answers. Even if I took the apple at £4.995 and the banana and the money at £4.996, either figure would do, as would any amount in between. You could keep halving the interval, but at what point could you tell me *exactly* where I was indifferent[^uncertainty]?

[^uncertainty]: However carefully I measure a continuous physical quantity such as the length of my piece of wood, there will still be some [uncertainty](https://www.bipm.org/documents/20126/2071204/JCGM_100_2008_E.pdf#page=17) associated with the result. But being uncertain as to the value of a quantity is a very different thing from being uncertain as to whether there is a quantity to measure in the first place.

Now suppose that for *every possible pair of offers* you knew which I would take. Eric Danan[^danan] shows that, given certain assumptions about my preferences and how I act upon them, you could work out exactly which offers I was indifferent between.

[^danan]: Eric Danan, [*Revealed Preference and Indifferent Selection* (2008), §4](https://www.ericdanan.net/research/indifferent.pdf#page=6). Theorem 1 assumes completeness, compatibility, upper semicontinuity, and strong upper nonsatiation. I assume transitivity in my example. [Danan does not require it](https://www.ericdanan.net/research/indifferent.pdf#page=4). See also [§7](https://www.ericdanan.net/research/indifferent.pdf#page=13) on the practical difficulty with monetary bonuses.

To see how this might work, suppose that, given the same fruit, I always prefer more money to less. Earlier I spoke of the transitivity of *strict* preference. Here I shall also assume that *weak* preference is transitive, i.e. if I like A at least as much as B, and B at least as much as C, then I like A at least as much as C.

If I strictly preferred the apple at £4.995, then by continuity you could increase the offer by a sufficiently small amount and I would still take the apple. If I were indifferent, *any* increase, however small, would give me an offer I strictly preferred to the original one, and hence to the apple.

How would you obtain all that information? And even if I gave you the lot, how would you establish that my preferences satisfied those assumptions?

Suppose you managed to do both. What have you actually measured?

Before you offered me any money I told you that I preferred the apple. I am assuming here that offering me either fruit with £0 thrown in amounts to offering me the fruit on its own.

<div>$$
(A,0) \succ (B,0)
$$</div>

Let us say you have established that I would be indifferent if you threw in £4.995 with the banana, and only at that amount.

<div>$$
(A,0) \sim (B,4.995)
$$</div>

Had I asked you "How much money would make up for my having the banana instead of the apple?" you could quite rightly have replied "£4.995". But had I asked you "*How much do I prefer the apple to the banana?*" what would have entitled you to give me the same answer[^quasilinear]?

[^quasilinear]: If I assume my utility function is *quasilinear in money*, I can express the difference in utility in pounds. What entitles me to make that assumption? Peter Caradonna even uses apples and money in [*A Least Squares Theory of Revealed Preference*, p. 5](https://www.petercaradonna.com/files/regression.pdf#page=5).

When did we establish that the strength of my original preference had a magnitude at all?

## Have I Changed the Question?

You could quite easily change the question without offering me a penny. Suppose you put two identical bottles of water in front of me and ask me to pick one. Surely I must be indifferent between the two?

Well, what exactly are you asking me to compare?

I am right-handed. It may simply be more convenient for me to pick up the bottle nearest my right hand. You could swap the two bottles around without my knowledge and I might still pick up the one on the right. Mind you, all I have done here is give you *a* reason why I might have picked that one. How did you establish that it was *the* reason?

You have gone to great lengths to ensure that the two *objects* are identical. As far as quenching my thirst is concerned, I am quite happy to grant you that the *outcome* is the same in either case. Have you gone to the same lengths to ensure that the two *actions* available to me are equally convenient[^edwards-bottles]?

[^edwards-bottles]: As Jonathan Edwards puts it in [*Freedom of the Will*, II.VI](https://ccel.org/ccel/edwards/will/will.iii.vi.html), "choosing the thing taken, and choosing to take, are diverse".

Let \\(E\\) mean that I picked up the bottle on the right, and \\(I_o\\) that I was indifferent as to which bottle you handed me.

<div>$$
\begin{gathered}
E \not\models I_o \qquad E \not\models \neg I_o \\
K_E E \not\models (K_E I_o \lor K_E \neg I_o)
\end{gathered}
$$</div>

You know which bottle I picked up. Do you know whether I cared which bottle I ended up with?

Now let \\(P_a\\) mean that I strictly preferred reaching for the bottle on the right to reaching for the one on the left. With the apple and the banana I was asking you to distinguish between a strict preference and indifference with respect to the *same two offers*. In this example, why could I not have both?

<div>$$
\Diamond (I_o \land P_a)
$$</div>

The \\(\Diamond\\) means "it is possible that". I might have no preference whatsoever as to which bottle you handed me and still have a very definite preference as to which one I would pick up myself.

Suppose that in asking me which bottle I preferred you happened to mention that the one on the left had cost you ten times as much as the one on the right. In trying to find out whether I had a preference you might very well have given me one.

If you did, you *altered the very thing you were trying to measure*. But you could have kept the prices to yourself, left my opinion of both bottles completely alone, and still *measured something else entirely*. Did you find out which bottle I preferred, which one I found easier to reach, or neither?

Suppose we could establish that offering me money had done absolutely nothing to alter my preference for apples over bananas. How much closer would we be to establishing that we had measured the strength of that preference in pounds sterling[^pricing]?

[^pricing]: Farquhar and Keller discuss both the introduction of money into the original problem and the assumption of additivity in [*Preference Intensity Measurement* (1989), §2.2](https://cpb-us-e2.wpmucdn.com/faculty.sites.uci.edu/dist/2/77/files/2011/06/Preference-Intensity-Measurement.pdf#page=4).

Now there is a perfectly good objection to this. How often do we go about measuring something by measuring something else? I have very little difficulty accepting that you could find out something about my original preference by offering me money. What I would like to know is how you established the relationship between the two. If you had to offer me twice as much money on one occasion as on another, how would you tell whether I wanted the apple more or had less use for the money?

Much the same question arises when you offer me a lottery[^lottery][^wakker]. You can certainly find things out about me that you could never have found out by asking me to choose between the individual prizes. How would you go about checking whether the strength of my preference for one prize over another, inferred from my choices between lotteries, agreed with my own assessment of it?

[^lottery]: See [§2.3 of the same paper](https://cpb-us-e2.wpmucdn.com/faculty.sites.uci.edu/dist/2/77/files/2011/06/Preference-Intensity-Measurement.pdf#page=5) on introducing risk into a choice where there was none to begin with.

[^wakker]: Peter Wakker, [*Separating Marginal Utility and Probabilistic Risk Aversion* (1994), §2](https://personal.eur.nl/wakker/pdfspubld/94.1sepmarguprobrav.pdf#page=3).

Abdellaoui, Barrios, and Wakker[^abdellaoui] actually tried this with sums of money. Once they allowed for how people weighted the probabilities, they found quite good agreement between the two methods *on average*. What I was particularly interested in was how well the two methods agreed for any one person. The authors point out that their results for individuals were inconclusive.

[^abdellaoui]: [*Reconciling Introspective Utility with Revealed Preference* (2007), pp. 368–369](https://personal.eur.nl/wakker/pdfspubld/07.1mocawa.pdf#page=14). See especially the discussion on p. 369 of how much more data they would need for each person.

## Where Ought I to Be Looking?

I have been reading about this from a few different directions. Joel Michell[^michell] makes a distinction between investigating whether something is quantitative and devising a procedure for measuring it. J. E. Wolff[^wolff] gives a possible criterion for what makes certain physical properties quantitative. Peter Farquhar and L. Robin Keller[^farquhar-keller] discuss the difficulty of measuring the strength of a preference without introducing something extraneous to the decision.

[^michell]: [*Quantitative Science and the Definition of Measurement in Psychology* (1997), §1.4](https://errorstatistics.com/wp-content/uploads/2015/02/michell-1997-1.pdf#page=5).

[^wolff]: J. E. Wolff, [*Quantitative Properties*, §§5–6](https://www.research.ed.ac.uk/en/publications/quantitative-properties/). The condition she gives for continuous scalar quantities is *sufficient*. She leaves open whether it is also *necessary*.

[^farquhar-keller]: [*Preference Intensity Measurement* (1989), §4](https://cpb-us-e2.wpmucdn.com/faculty.sites.uci.edu/dist/2/77/files/2011/06/Preference-Intensity-Measurement.pdf#page=7).

Suppose you used the first row of numbers I gave you earlier to predict which fruit I would pick and got it right every single time. I could have done exactly the same thing with the second row. How much nearer are we to answering the question of whether I prefer apples to bananas *twice as much* as I prefer bananas to coconuts?

<h2 id="questions">The Questions</h2>

### I. The Metaphysical Question

What is it about an attribute or relation which makes it quantitative, independently of our ability to represent it numerically?

Are there necessary and sufficient structural conditions which distinguish a merely ordered property from a quantitative one[^ordinal-quantity]? If so, what are they?

[^ordinal-quantity]: The *International Vocabulary of Metrology* uses the term [*ordinal quantity*](https://jcgm.bipm.org/vim/en/1.26.html) and even speaks of ordering such quantities according to their *magnitude*. I am using the word *magnitude* in a stronger sense here. Having established which of two things is greater, what else would have to be true of the property itself before I could say *how much greater*?

### II. The Particular Question of Human Preferences

Does the strength of an individual's preference for one thing over another possess a magnitude? Is there anything more to the relation than an ordering of the alternatives, or even an ordering of the strengths of the preferences between them?

Even if the strength of a preference does possess a magnitude, what grounds do we have for assuming that we can assign a number to each alternative such that the arithmetic difference between any two of those numbers gives us the strength of the corresponding preference? Bear in mind that I am asking you to use the *same assignment of numbers* throughout.

Even if an individual's preferences admit of a cardinal utility representation, what grounds do we have for believing that the cardinal structure of that representation corresponds to an independently existing property of those preferences[^mindless]?

[^mindless]: Faruk Gul and Wolfgang Pesendorfer are quite happy to dispense with a psychological interpretation of utility in [*The Case for Mindless Economics*](https://www.princeton.edu/~fgul/mindless.pdf). I have no difficulty seeing how useful a model of my choices might be. How much does it tell me about what goes on in my head?

Suppose I preferred an apple to a banana and you had worked out how much money you would have to offer me to take the banana instead. I am now comparing the apple with the banana *and the money*. What entitles you to say that the amount of money measures the strength of my *original* preference for the apple over the banana?

### III. The Justification of the Axioms

What independent grounds do we have for believing that human preferences satisfy the structural axioms employed in the various utility representation theorems?

How would we go about establishing *transitivity*, *continuity*, *independence*, or *solvability*, depending on the theorem in question?

Which of these axioms, if any, are *synthetic a priori*[^synthetic] truths about human action?

[^synthetic]: Take transitivity, for instance. Suppose it forms no part of what I mean by a preference. Could I nevertheless know, independently of experience, that my preferences are transitive? See Immanuel Kant, [*Critique of Pure Reason*, Introduction, §§I and IV](https://depts.washington.edu/lsearlec/TEXTS/KANT/CR_PURE_R/1-PREFS.HTM).

Which of them have we actually found to hold by observing people? Which do we think *ought* to hold if we are to consider somebody rational? And have we assumed any of them simply because it makes the mathematics easier?

Suppose you wanted to work out what I preferred from watching what I did[^mises]. I could quite happily grant you that my preferences satisfied every single axiom of your representation theorem. What, if anything, would that tell you about how I act upon those preferences? Would it tell you, for instance, that given the choice between two things I would always pick the one I strictly preferred? If you have to make any further assumptions, how would you go about justifying them independently?

[^mises]: Ludwig von Mises gives the example of somebody observing the crowds at Grand Central Terminal during rush hour. I could conceivably predict the movements of the crowd with a remarkable degree of accuracy without having the slightest conception of what a train was, let alone why anybody would want to catch one. See [*Epistemological Relativism in the Sciences of Human Action*, §VI](https://mises.org/online-book/money-method-and-market-process/method/3-epistemological-relativism-sciences-human-action).

### IV. The Epistemological Question

Given a particular property, how would we go about establishing whether it was even possible to identify it empirically, either directly or indirectly?

Suppose you and I disagreed as to whether I was indifferent between two offers, yet we could both account for every choice you had seen me make. Have you simply not seen me make enough choices? How would we go about showing that *no* further observation of my choices could possibly settle the matter?

Suppose we both agreed that the results of my experiment exhibited a particular quantitative structure. How would I convince you that the property itself possessed that quantitative structure? You might quite reasonably ask whether I had introduced that very structure in devising the experiment.

To what extent does the act of measurement[^rovelli] alter the property we are attempting to measure, and how do we account for any such alteration?

[^rovelli]: That I have interacted with a system does not in itself tell you what I have done to the particular property I am interested in. On measurement as an interaction between physical systems, see Carlo Rovelli, [*Relational Quantum Mechanics* (1996), p. 15](https://arxiv.org/pdf/quant-ph/9609002#page=15).

Even if I could account for every last one of those alterations, I might still have made a mistake. In trying to find some way of measuring one thing I might very well have ended up measuring something else entirely. How would I find out if I had?

Suppose you and I had independently devised two quite different ways of measuring what we both took to be the same property. How would we establish that we were in fact measuring the same thing?

I would be particularly interested in an example where somebody had good reason to doubt that a particular property was quantitative in the first place. How did they go about establishing that it was? What could they have observed which would have convinced them otherwise[^loudness]?

[^loudness]: For an idea of the sort of test I have in mind, see [Steingrimsson and Luce (2005)](https://doi.org/10.1016/j.jmp.2005.03.003). They worked out how certain judgements of loudness would have to agree with one another if their model were correct, and then asked people to make those judgements.

<div class="fleuron">&#10086;</div>


If you know of any books, papers, or arguments which address any of these questions, I would be very grateful for the references. I would be equally interested to find out where I have misunderstood something.


Regards,

Ginger Bill
