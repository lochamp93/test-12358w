// Sabliers : overlay des points des maisons
// Réglages : settings/settings.json (valeurs par défaut) et paramètres de l'URL.
// Points : variable Streamer.bot « maisons », gérée par l'action « Maisons | Gérer ».

const stageEl = document.getElementById('stage');
let ws = null;
let link = null, linkKey = '';
let state = null;             // vraies valeurs de Streamer.bot
let demo = null;              // exemple de l'aperçu (boutons de test compris)
let defaultColors = null;     // couleurs par défaut du Chat des maisons
let shown = null;             // points affichés
let hideTimer = null;
const houses = {};

///////////////
// AFFICHAGE //
///////////////

function Build() {
	const box = document.getElementById('houses');
	Maisons.IDS.forEach((id, i) => {
		const el = document.createElement('div');
		el.className = 'house';
		el.style.left = `${48 + i * 232}px`;
		el.innerHTML = `<div class="crown">${CROWN}</div><canvas></canvas><div class="plate"><img alt="" src="${Maisons.crest(id)}"><div class="name">${Maisons.NAMES[id]}</div><div class="score"><span>0</span></div></div>`;
		box.appendChild(el);
		const c = CREST_COLORS[id];
		el.style.setProperty('--tile', c.back);
		el.style.setProperty('--tile-edge', c.edge);
		el.style.setProperty('--tile-icon', c.icon);
		houses[id] = { el, glass: new Hourglass(el.querySelector('canvas')), score: el.querySelector('.score span'), value: 0, raf: 0 };
	});
}

// Styles sans sablier : « Minimaliste » et « Points seuls »
const IsLight = () => ws.values.theme !== 'sabliers';

function ApplySettings() {
	const s = ws.values;
	const font = String(s.font || '').trim().replace(/["']/g, '');
	const set = (k, v) => stageEl.style.setProperty(k, v);
	set('--font', font ? `"${font}"` : '"Cormorant Garamond"');
	set('--size', `${s.fontSize}px`);
	set('--text', s.textColor);
	const light = IsLight(), minimal = s.theme === 'minimal';
	stageEl.classList.toggle('light', light);
	stageEl.classList.toggle('score-only', s.theme === 'score');
	stageEl.classList.toggle('minimal', minimal);
	stageEl.classList.toggle('no-stone', light || !s.stone);

	// Place de chaque maison selon le style et la disposition
	const crest = minimal || (!light && s.showCrest), name = !light && s.showName, score = light || s.showScore;
	const cols = { row: 4, column: 1, grid: 2 }[s.layout], rows = 4 / cols;
	const plate = (crest ? 78 : 0) + (name ? s.fontSize * 1.12 : 0) + (score ? s.fontSize * 1.52 : 0);
	let left, stepX, stepY, width, height;
	if (light) { // blasons ou points seuls, avec la place du halo
		const cell = minimal ? plate : 72;
		left = 20;
		stepX = minimal ? 120 : 92;
		stepY = Math.round(cell + 20);
		width = left * 2 + stepX * cols;
		height = Math.round(64 + stepY * rows - 20);
	} else {
		left = 48;
		stepX = 232;
		stepY = Math.round(plate ? 658 + plate + 24 : 660);
		width = 72 + stepX * cols;
		height = stepY * rows;
	}
	set('--stage-w', `${width}px`);
	set('--stage-h', `${height}px`);
	set('--house-h', `${stepY}px`);
	stageEl.dataset.w = width;
	stageEl.dataset.h = height;
	const stone = document.getElementById('stone');
	const key = `${cols}x${rows}x${stepY}`;
	if (!light && s.stone && stone.dataset.key !== key) { stone.dataset.key = key; stone.innerHTML = StoneSVG(stepY, cols).repeat(rows); }
	Maisons.IDS.forEach((id, i) => {
		const el = houses[id].el;
		el.style.left = `${left + (i % cols) * stepX}px`;
		el.style.top = `${Math.floor(i / cols) * stepY}px`;
		el.querySelector('.plate img').style.display = crest ? '' : 'none';
		el.querySelector('.name').style.display = name ? '' : 'none';
		el.querySelector('.score').style.display = score ? '' : 'none';
	});
	Fit();
	Render(false);
	const refit = () => Maisons.IDS.forEach(id => SetScore(houses[id], houses[id].score.textContent, true));
	refit();
	document.fonts.ready.then(refit);
	UpdateVisibility(false);
}

// La scène remplit la source OBS ; les sabliers sont dessinés à la taille réelle (nets en 1440p)
function Fit() {
	const scale = Math.min(innerWidth / Number(stageEl.dataset.w || 1000), innerHeight / Number(stageEl.dataset.h || 800)) || 1;
	stageEl.style.setProperty('--scale', scale);
	const res = Math.max(0.5, Math.min(3, scale * (window.devicePixelRatio || 1)));
	Maisons.IDS.forEach(id => houses[id].glass.setLook(Colors()[id][0], res));
}

// Couleurs choisies dans le Chat des maisons (publiées dans la variable), sinon ses valeurs par défaut
function Colors() {
	const c = (state && state.config.colors) || {};
	return Object.fromEntries(Maisons.IDS.map(id => [id, Array.isArray(c[id]) && c[id].length === 2 ? c[id] : defaultColors[id]]));
}

const Points = () => (demo || state || Maisons.empty()).points;

function Render(animated) {
	const s = ws.values, points = Points();
	const max = Math.max(...Object.values(points));
	const leaders = Maisons.IDS.filter(id => points[id] === max);
	Maisons.IDS.forEach(id => {
		const h = houses[id];
		h.glass.setFill(s.fill === 'leader' ? (max ? points[id] / max : 0) : points[id] / s.goal, animated && s.gems && !IsLight());
		h.el.classList.toggle('leader', s.crown && !IsLight() && max > 0 && leaders.length === 1 && leaders[0] === id);
		CountTo(h, points[id], animated);
	});
	shown = { ...points };
}

// Points seuls : les grands nombres rétrécissent pour rester dans le carré
function SetScore(h, text, force) {
	const resize = force || h.score.textContent.length !== text.length;
	h.score.textContent = text;
	if (!resize) return;
	h.score.style.fontSize = '';
	if (ws.values.theme === 'score' && h.score.offsetWidth > 60) h.score.style.fontSize = `${60 / h.score.offsetWidth}em`;
}

function CountTo(h, value, animated) {
	cancelAnimationFrame(h.raf);
	const from = h.value, start = performance.now();
	const show = (v) => { h.value = v; SetScore(h, Math.round(v).toLocaleString('fr-FR')); };
	if (!animated || from === value) { show(value); return; }
	const step = (now) => {
		const p = Math.min(1, (now - start) / 900);
		show(from + (value - from) * (1 - Math.pow(1 - p, 3)));
		if (p < 1) h.raf = requestAnimationFrame(step);
	};
	h.raf = requestAnimationFrame(step);
}

// Minimaliste : léger halo aux couleurs du blason ; il grossit quand la maison gagne des points, rétrécit quand elle en perd
function Glow(id, up) {
	const img = houses[id].el.querySelector(ws.values.theme === 'score' ? '.score' : '.plate img');
	img.style.setProperty('--glow', Maisons.readable(CREST_COLORS[id].back, '#26262a', 3.4));
	img.classList.remove('glow', 'glow-down');
	void img.offsetWidth; // relance l'animation
	img.classList.add(up ? 'glow' : 'glow-down');
}

function FloatDelta(id, delta) {
	const el = document.createElement('div');
	el.className = 'delta' + (delta < 0 ? ' minus' : '');
	el.style.setProperty('--glow', Maisons.readable(Colors()[id][0], '#26262a', 4.5));
	el.textContent = (delta > 0 ? '+' : '−') + Math.abs(delta).toLocaleString('fr-FR');
	houses[id].el.appendChild(el);
	setTimeout(() => el.remove(), 2400);
}

function Update() {
	const points = Points();
	if (!shown || !Maisons.IDS.some(id => shown[id] !== points[id])) return;
	const before = shown;
	const hidden = stageEl.classList.contains('hidden');
	UpdateVisibility(true);
	const play = () => {
		if (IsLight()) Maisons.IDS.forEach(id => { const d = Points()[id] - before[id]; if (d) Glow(id, d > 0); });
		else if (ws.values.floating) Maisons.IDS.forEach(id => { const d = Points()[id] - before[id]; if (d) FloatDelta(id, d); });
		Render(true);
	};
	shown = { ...points }; // un second changement pendant l'entrée repart de ces valeurs
	if (hidden) setTimeout(play, 600); else play(); // la scène finit d'entrer avant la chute
}

////////////////
// VISIBILITÉ //
////////////////

function SetHidden(hidden, anim) {
	if (stageEl.classList.contains('hidden') === hidden) return;
	stageEl.classList.toggle('instant', anim === 'none');
	stageEl.classList.toggle('rise', anim === 'rise');
	void stageEl.offsetWidth;
	stageEl.classList.toggle('hidden', hidden);
}

function UpdateVisibility(changed) {
	const s = ws.values;
	if (s.display === 'always') { clearTimeout(hideTimer); SetHidden(false, 'fade'); return; }
	if (!changed && !ws.demo) { if (!hideTimer) SetHidden(true, 'none'); return; }
	SetHidden(false, s.animIn);
	clearTimeout(hideTimer);
	// Aperçu : reste visible pour régler le rendu, sauf après un bouton de test
	if (changed) hideTimer = setTimeout(() => { hideTimer = null; SetHidden(true, s.animOut); }, s.displayDuration * 1000 + 600);
}

//////////////////
// STREAMER.BOT //
//////////////////

function OnState(next) {
	const first = !state;
	state = next;
	Fit(); // couleurs éventuellement changées
	if (first) {
		// Aperçu : les vraies valeurs remplacent l'exemple dès qu'il y a des points
		if (demo && Object.values(state.points).some(v => v > 0)) demo = null;
		Render(false);
		return;
	}
	if (demo && Maisons.IDS.some(id => state.points[id])) demo = null;
	Update();
}

// Barème des évènements Twitch, appliqué par l'action (vide : désactivé)
function EventPoints() {
	const s = ws.values;
	if (!s.events) return {};
	return { sub1: s.ptsSub1, sub2: s.ptsSub2, sub3: s.ptsSub3, gift: s.ptsGift, delete: s.ptsDelete, timeout: s.ptsTimeout, ban: s.ptsBan };
}

function Connect() {
	const { address, port } = ws.values;
	const key = `${address}:${port}`;
	if (link && key === linkKey) { link.publish(); return; } // pas de reconnexion inutile
	if (link) link.close();
	linkKey = key;
	state = null;
	link = Maisons.connect({
		host: address, port, passive: ws.demo, getAction: () => ws.values.actionName, onState: OnState,
		publish: () => ({ command: ws.values.command.trim(), permission: ws.values.permission, announce: ws.values.announce, announceEvents: ws.values.announceEvents, events: EventPoints() })
	});
}

//////////////////////////////////////////
// APERÇU : boutons de la page de réglages //
//////////////////////////////////////////

let turn = 0;
function Test(delta) {
	const id = Maisons.IDS[turn++ % 4];
	const points = { ...Points() };
	points[id] = Math.max(0, points[id] + delta);
	demo = { points };
	Update();
}
window.PreviewAdd = () => Test(10);
window.PreviewBig = () => Test(100);
window.PreviewSub = () => Test(-20);
window.PreviewHide = () => { clearTimeout(hideTimer); hideTimer = null; SetHidden(true, ws.values.animOut); };

///////////////
// DÉMARRAGE //
///////////////

(async function Init() {
	try {
		const chat = await (await fetch('../chat-maisons/settings/settings.json', { cache: 'no-cache' })).json();
		defaultColors = Maisons.colorsFrom(WidgetSettings.parseAll(chat, new URLSearchParams()));
		ws = await WidgetSettings.load('settings/settings.json', () => { ApplySettings(); Connect(); });
	} catch (e) {
		console.error('[Sabliers] Réglages illisibles :', e);
		return;
	}
	if (ws.demo) demo = { points: { gryffondor: 210, serpentard: 335, serdaigle: 280, poufsouffle: 145 } };
	Build();
	ApplySettings();
	window.addEventListener('resize', Fit);
	Connect();
})();
