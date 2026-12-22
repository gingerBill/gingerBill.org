// The ordinary disclosures and their margin notes work without this script.
// Build the alternative reading order from the same notes and numbered propositions.
(function () {
	const appendix = document.getElementById('appendix');
	const nav = appendix.querySelector('.gb-views');
	if (!nav) return;
	const views = nav.querySelectorAll('[aria-controls]');
	const expand = nav.querySelector('.gb-expand');
	const propositions = document.getElementById('gb-props');
	const fallacies = document.getElementById('gb-fallacies');
	for (const topic of propositions.children) {
		// The right margin is shared with the non sequiturs. Keep the inline
		// notes in place for narrow screens and put a copy in the wide layout.
		const entry = topic.querySelector('.gb-entry');
		let margin = entry.querySelector('.gb-margin');
		for (const note of entry.querySelectorAll('.sidenote:not(.sidenote-repeat)')) {
			if (!margin) {
				margin = document.createElement('div');
				margin.className = 'gb-margin';
				entry.append(margin);
			}
			const source = document.createElement('p');
			source.className = 'gb-source';
			source.append(...note.cloneNode(true).childNodes);
			margin.append(source);
		}
		const notes = topic.querySelectorAll('aside');
		notes.forEach(function (note, index) {
			const section = document.createElement('section');
			const heading = document.createElement('h3');
			const title = topic.querySelector('summary');
			const number = title.firstElementChild.cloneNode(true);
			if (notes.length > 1) number.append(' (' + String.fromCharCode(97 + index) + ')');
			heading.append(number, title.textContent.slice(title.firstElementChild.textContent.length));
			const named = topic.querySelector('#proposition-' + note.dataset.proof);
			const entries = named ? [named] : topic.querySelectorAll('p[id^="proposition-"]');
			const ref = document.createElement('span');
			ref.className = 'gb-ref';
			ref.textContent = entries.length === 1 ? 'Prop. ' : 'Props. ';
			entries.forEach(function (entry, i) {
				if (i) ref.append('–');
				const link = document.createElement('a');
				link.href = '#' + entry.id;
				link.textContent = entry.id.split('-')[1];
				link.addEventListener('click', function (event) {
					if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) show(propositions);
				});
				ref.append(link);
			});
			if (entries.length) heading.append(' ', ref);

			const pair = document.createElement('div');
			pair.className = 'gb-pair';
			const [, premise, arrow, conclusion, reason] = note.children;
			pair.append(premise.cloneNode(true), arrow.cloneNode(true), conclusion.cloneNode(true));

			const explanation = document.createElement('details');
			const question = document.createElement('summary');
			question.textContent = 'Why does it not follow?';
			explanation.append(question, reason.cloneNode(true));
			if (note.dataset.proof) {
				const proof = topic.querySelector('[data-form="' + note.dataset.proof + '"]');
				if (proof) explanation.append(proof.cloneNode(true));
			}
			section.append(heading, pair, explanation);
			fallacies.append(section);
		});
	}

	let active = propositions;
	function label() {
		expand.textContent = active.querySelector('details:not([open])') ? 'Expand all' : 'Collapse all';
	}
	function show(view) {
		active = view;
		propositions.hidden = active !== propositions;
		fallacies.hidden = active !== fallacies;
		for (const button of views) {
			button.setAttribute('aria-pressed', String(button.getAttribute('aria-controls') === active.id));
		}
		label();
	}
	for (const button of views) {
		button.addEventListener('click', function () {
			show(document.getElementById(button.getAttribute('aria-controls')));
		});
	}
	expand.addEventListener('click', function () {
		const open = !!active.querySelector('details:not([open])');
		active.querySelectorAll('details').forEach(function (part) { part.open = open; });
		label();
	});
	appendix.addEventListener('toggle', label, true);
	if (!fallacies.querySelector('section')) views.forEach(button => button.hidden = true);
	nav.hidden = false;

	// A link to a proposition must also work from the non sequiturs view.
	function reveal() {
		const target = document.getElementById(location.hash.slice(1));
		if (!target || !propositions.contains(target) || !target.matches('p[id]')) return;
		show(propositions);
		appendix.open = true;
		target.closest('details').open = true;
		target.scrollIntoView();
	}
	window.addEventListener('hashchange', reveal);
	reveal();
})();
