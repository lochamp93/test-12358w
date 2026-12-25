/*
 * Dessin : page de dessin en ligne, avec export en PNG ou en lien.
 *
 * Le dessin est une liste d'opérations (traits, remplissages, effacements) dont les
 * coordonnées partent du centre de la feuille : annuler, rétablir et changer de format
 * consistent à rejouer la liste. Le fond n'est appliqué qu'à l'affichage et à l'export.
 */
'use strict';

const $ = (id) => document.getElementById(id);
const FORMATS = { landscape: [1280, 720], square: [1000, 1000] };
const COLORS = ['#000000', '#FFFFFF', '#8E8E93', '#FF383C', '#FF8D28', '#FFCC00', '#34C759', '#0088FF', '#CB30E0', '#AC7F5E'];
const HIGHLIGHT_ALPHA = 0.4;
const CHECKPOINT_EVERY = 12;	// une image de reprise toutes les 12 opérations
const DRAFT_KEY = 'dessin-brouillon';
const API = String(window.DESSIN_API || '').replace(/\/+$/, '');

const drawing = $('drawing'), live = $('live'), sheet = $('sheet'), cursor = $('cursor');
const ctx = drawing.getContext('2d', { willReadFrequently: true });
const liveCtx = live.getContext('2d');

const state = {
	tool: 'pen',
	color: '#000000',
	sizes: { pen: 10, highlighter: 40, eraser: 50 },
	format: 'landscape',
	background: 'color',
	backgroundColor: '#FFFFFF',
};
let ops = [];
let redoStack = [];
let checkpoints = [];	// [{ count, canvas }]
let stroke = null;		// trait en cours
let sentUrl = '';		// lien du dessin actuel, s'il a déjà été envoyé
let sending = false;

/* ---------- Rendu ---------- */

function makeCanvas() {
	const c = document.createElement('canvas');
	c.width = drawing.width;
	c.height = drawing.height;
	return c;
}

// Découpe un trait lissé (courbes passant par le milieu des points) en petits segments
// droits, du point « from » (indice dans op.p) jusqu'au dernier milieu, ou au bout si « end ».
function flatten(op, from, end) {
	const p = op.p, last = p.length - 2, out = [];
	const middle = (i) => i <= 0 ? [p[0], p[1]] : [(p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2];
	let [x, y] = middle(from - 2);
	out.push(x, y);
	for (let i = from; i < last; i += 2) {
		const [ex, ey] = middle(i), cx = p[i], cy = p[i + 1];
		// Juste assez de segments pour rester à moins de 0,1 px de la courbe
		const n = Math.max(1, Math.ceil(Math.sqrt(Math.hypot(x - 2 * cx + ex, y - 2 * cy + ey) / 0.4)));
		for (let k = 1; k <= n; k++) {
			const t = k / n, u = 1 - t;
			out.push(u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey);
		}
		x = ex;
		y = ey;
	}
	if (end) out.push(p[last], p[last + 1]);
	return out;
}

// Dessine les segments comme des gélules pleines, toutes tournées dans le même sens et
// remplies en une fois. Safari laisse des trous quand il trace lui-même (stroke) une
// courbe épaisse dans un virage serré : cette méthode ne passe pas par stroke().
function fillSegments(c, points, size, color) {
	const ox = drawing.width / 2, oy = drawing.height / 2, r = size / 2, quarter = Math.PI / 2;
	c.fillStyle = color;
	c.beginPath();
	if (points.length === 2) c.arc(points[0] + ox, points[1] + oy, r, 0, Math.PI * 2);
	for (let i = 2; i < points.length; i += 2) {
		const x1 = points[i - 2] + ox, y1 = points[i - 1] + oy, x2 = points[i] + ox, y2 = points[i + 1] + oy;
		const angle = Math.atan2(y2 - y1, x2 - x1);
		c.moveTo(x1 + r * Math.cos(angle + quarter), y1 + r * Math.sin(angle + quarter));
		c.arc(x1, y1, r, angle + quarter, angle + 3 * quarter);
		c.arc(x2, y2, r, angle - quarter, angle + quarter);
		c.closePath();
	}
	c.fill('nonzero');
}

const tracePath = (c, op, color) => fillSegments(c, op.p.length <= 2 ? op.p : flatten(op, 2, true), op.s, color);

function applyOp(op) {
	ctx.save();
	if (op.t === 'clear') ctx.clearRect(0, 0, drawing.width, drawing.height);
	else if (op.t === 'fill') floodFill(op);
	else {
		if (op.t === 'eraser') ctx.globalCompositeOperation = 'destination-out';
		if (op.t === 'highlighter') ctx.globalAlpha = HIGHLIGHT_ALPHA;
		tracePath(ctx, op, op.c || '#000');
	}
	ctx.restore();
}

// Remplissage de la zone touchée, étendu de 2 px sous les bords lissés pour éviter un liseré
function floodFill(op) {
	const w = drawing.width, h = drawing.height;
	const x0 = Math.floor(op.x + w / 2), y0 = Math.floor(op.y + h / 2);
	if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h) return;
	const image = ctx.getImageData(0, 0, w, h), d = image.data;
	const start = (y0 * w + x0) * 4;
	const [r, g, b, a] = [d[start], d[start + 1], d[start + 2], d[start + 3]];
	const same = (i) => {
		const k = i * 4;
		if (a < 8) return d[k + 3] < 90;
		return Math.abs(d[k] - r) < 40 && Math.abs(d[k + 1] - g) < 40 && Math.abs(d[k + 2] - b) < 40 && Math.abs(d[k + 3] - a) < 60;
	};

	const mask = new Uint8Array(w * h), stack = [y0 * w + x0];
	mask[stack[0]] = 1;
	const push = (i) => { if (!mask[i] && same(i)) { mask[i] = 1; stack.push(i); } };
	while (stack.length) {
		const i = stack.pop(), x = i % w;
		if (x > 0) push(i - 1);
		if (x < w - 1) push(i + 1);
		if (i >= w) push(i - w);
		if (i < w * (h - 1)) push(i + w);
	}
	for (let ring = 2; ring <= 3; ring++) {
		for (let i = 0; i < mask.length; i++) {
			if (mask[i] !== ring - 1) continue;
			const x = i % w;
			if (x > 0 && !mask[i - 1]) mask[i - 1] = ring;
			if (x < w - 1 && !mask[i + 1]) mask[i + 1] = ring;
			if (i >= w && !mask[i - w]) mask[i - w] = ring;
			if (i < w * (h - 1) && !mask[i + w]) mask[i + w] = ring;
		}
	}

	const c = [1, 3, 5].map((n) => parseInt(op.c.slice(n, n + 2), 16));
	for (let i = 0; i < mask.length; i++) {
		if (!mask[i]) continue;
		const k = i * 4;
		// Au cœur de la zone, la couleur remplace ; au bord, elle passe derrière le trait existant
		const over = mask[i] === 1 && a >= 8 ? 0 : d[k + 3] / 255;
		for (let n = 0; n < 3; n++) d[k + n] = d[k + n] * over + c[n] * (1 - over);
		d[k + 3] = 255;
	}
	ctx.putImageData(image, 0, 0);
}

function addCheckpoint() {
	const copy = makeCanvas();
	copy.getContext('2d').drawImage(drawing, 0, 0);
	checkpoints.push({ count: ops.length, canvas: copy });
	if (checkpoints.length > 4) checkpoints.shift();
}

// Redessine tout depuis la dernière image de reprise utilisable
function redraw() {
	checkpoints = checkpoints.filter((c) => c.count <= ops.length);
	const from = checkpoints[checkpoints.length - 1];
	ctx.clearRect(0, 0, drawing.width, drawing.height);
	if (from) ctx.drawImage(from.canvas, 0, 0);
	ops.slice(from ? from.count : 0).forEach(applyOp);
}

function setFormat() {
	const [w, h] = FORMATS[state.format];
	drawing.width = live.width = w;
	drawing.height = live.height = h;
	checkpoints = [];
	redraw();
	fitSheet();
}

function fitSheet() {
	const box = $('stage').getBoundingClientRect(), [w, h] = FORMATS[state.format];
	const scale = Math.max(0.05, Math.min((box.width - 2) / w, (box.height - 2) / h));
	sheet.style.width = Math.floor(w * scale) + 'px';
	sheet.style.height = Math.floor(h * scale) + 'px';
}

/* ---------- Historique ---------- */

function changed() {
	sentUrl = '';
	refreshButtons();
	try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ops, format: state.format, background: state.background, backgroundColor: state.backgroundColor })); } catch (e) { }
}

function commit(op) {
	ops.push(op);
	redoStack = [];
	if (ops.length % CHECKPOINT_EVERY === 0) addCheckpoint();
	changed();
}

function undo() {
	if (stroke || !ops.length) return;
	redoStack.push(ops.pop());
	redraw();
	changed();
}

function redo() {
	if (stroke || !redoStack.length) return;
	const op = redoStack.pop();
	applyOp(op);
	ops.push(op);
	if (ops.length % CHECKPOINT_EVERY === 0) addCheckpoint();
	changed();
}

const isEmpty = () => !ops.length || ops[ops.length - 1].t === 'clear';

function refreshButtons() {
	$('undoButton').disabled = !ops.length;
	$('redoButton').disabled = !redoStack.length;
	$('clearButton').disabled = $('downloadButton').disabled = isEmpty();
	$('linkButton').disabled = isEmpty() || sending;
}

/* ---------- Tracé au pointeur ---------- */

// Coordonnées dans la feuille, à partir de son centre
function toSheet(e) {
	const box = sheet.getBoundingClientRect();
	const round = (n) => Math.round(n * 10) / 10;
	return [
		round(((e.clientX - box.left) / box.width - 0.5) * drawing.width),
		round(((e.clientY - box.top) / box.height - 0.5) * drawing.height),
	];
}

// Tracé en direct : seuls les segments nouveaux sont ajoutés, le trait complet est
// redessiné proprement au relâchement. La gomme agit directement sur le dessin.
function drawLive() {
	if (!stroke) {
		liveCtx.clearRect(0, 0, live.width, live.height);
		return;
	}
	const op = stroke.op, erase = op.t === 'eraser', c = erase ? ctx : liveCtx, last = op.p.length - 2;
	live.style.opacity = op.t === 'highlighter' ? HIGHLIGHT_ALPHA : 1;
	c.save();
	if (erase) c.globalCompositeOperation = 'destination-out';
	if (!last) fillSegments(c, op.p, op.s, op.c || '#000');
	else if (last > stroke.done) {
		fillSegments(c, flatten(op, stroke.done, false), op.s, op.c || '#000');
		stroke.done = last;
	}
	c.restore();
}

sheet.addEventListener('pointerdown', (e) => {
	if (stroke || e.button !== 0 || !e.isPrimary) return;
	e.preventDefault();
	const [x, y] = toSheet(e);
	if (state.tool === 'fill') {
		const op = { t: 'fill', x, y, c: state.color };
		applyOp(op);
		commit(op);
		return;
	}
	const op = { t: state.tool, s: state.sizes[state.tool], p: [x, y] };
	if (state.tool !== 'eraser') op.c = state.color;
	stroke = { id: e.pointerId, op, done: 2 };	// done : premier point pas encore tracé
	try { sheet.setPointerCapture(e.pointerId); } catch (err) { }
	drawLive();
});

sheet.addEventListener('pointermove', (e) => {
	moveCursor(e);
	if (!stroke || e.pointerId !== stroke.id) return;
	const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
	(events.length ? events : [e]).forEach((ev) => {
		const [x, y] = toSheet(ev), p = stroke.op.p;
		if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) >= 1.5) p.push(x, y);
	});
	drawLive();
});

function endStroke(e) {
	if (!stroke || e.pointerId !== stroke.id) return;
	const op = stroke.op;
	stroke = null;
	drawLive();
	if (op.t !== 'eraser') applyOp(op);
	ops.push(op);
	// Gomme : on rejoue le trait proprement (le tracé en direct repasse plusieurs fois)
	if (op.t === 'eraser') redraw();
	ops.pop();
	commit(op);
}
sheet.addEventListener('pointerup', endStroke);
sheet.addEventListener('pointercancel', endStroke);

function moveCursor(e) {
	const sized = e.pointerType !== 'touch' && state.tool !== 'fill';
	cursor.hidden = !sized;
	sheet.classList.toggle('sized', sized);
	if (!sized) return;
	const box = sheet.getBoundingClientRect();
	const size = Math.max(3, state.sizes[state.tool] * box.width / drawing.width);
	cursor.style.width = cursor.style.height = size + 'px';
	cursor.style.left = e.clientX - box.left + 'px';
	cursor.style.top = e.clientY - box.top + 'px';
}
sheet.addEventListener('pointerleave', () => { cursor.hidden = true; });

/* ---------- Outils et couleurs ---------- */

// Remplissage du slider (voir -common/styles/apple.css)
function fillSlider() {
	const s = $('size');
	s.style.setProperty('--value', (s.value - s.min) / (s.max - s.min));
}

function setTool(tool) {
	state.tool = tool;
	document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === tool));
	const sized = tool in state.sizes;
	$('size').disabled = !sized;
	if (sized) { $('size').value = state.sizes[tool]; fillSlider(); }
	cursor.hidden = true;
	sheet.classList.remove('sized');
}

function setColor(color) {
	state.color = color.toUpperCase();
	$('color').value = color.toLowerCase();
	$('colorHex').value = state.color;
	$('colorHex').classList.remove('invalid');
	document.querySelectorAll('#palette button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.color === state.color));
	if (state.tool === 'eraser') setTool('pen');
}

function setBackground() {
	const colored = state.background === 'color';
	$('format').value = state.format;
	$('background').value = state.background;
	$('backgroundFields').hidden = !colored;
	$('backgroundColor').value = state.backgroundColor.toLowerCase();
	$('backgroundHex').value = state.backgroundColor;
	$('backgroundHex').classList.remove('invalid');
	drawing.style.background = colored ? state.backgroundColor : 'transparent';
}

// Sélecteur de couleur + champ hexadécimal
function bindColor(picker, hex, apply) {
	picker.addEventListener('input', () => apply(picker.value.toUpperCase()));
	hex.addEventListener('input', () => {
		const value = '#' + hex.value.trim().replace(/^#/, '');
		const ok = /^#[0-9a-f]{6}$/i.test(value);
		hex.classList.toggle('invalid', !ok);
		if (ok) apply(value.toUpperCase());
	});
}

/* ---------- Export ---------- */

// Zone réellement dessinée, avec une petite marge (null si la feuille est vide)
function drawnArea() {
	const w = drawing.width, h = drawing.height, d = ctx.getImageData(0, 0, w, h).data, margin = 8;
	let left = w, top = h, right = -1, bottom = -1;
	for (let y = 0, k = 3; y < h; y++) {
		for (let x = 0; x < w; x++, k += 4) {
			if (d[k] < 8) continue;
			if (x < left) left = x;
			if (x > right) right = x;
			if (y < top) top = y;
			bottom = y;
		}
	}
	if (right < 0) return null;
	left = Math.max(0, left - margin);
	top = Math.max(0, top - margin);
	return { left, top, width: Math.min(w, right + 1 + margin) - left, height: Math.min(h, bottom + 1 + margin) - top };
}

// Fond coloré : la feuille entière. Fond transparent : seulement la zone dessinée.
// Pour un lien, la largeur de la feuille est gardée et le dessin est calé à gauche : le
// multichat affiche les images sur toute sa largeur, un petit dessin y serait agrandi.
function exportBlob(forLink) {
	const out = makeCanvas(), c = out.getContext('2d');
	const area = state.background === 'none' ? drawnArea() : null;
	if (area) {
		if (!forLink) out.width = area.width;
		out.height = area.height;
		c.drawImage(drawing, -area.left, -area.top);
	}
	else {
		if (state.background === 'color') {
			c.fillStyle = state.backgroundColor;
			c.fillRect(0, 0, out.width, out.height);
		}
		c.drawImage(drawing, 0, 0);
	}
	return new Promise((ok, ko) => out.toBlob((b) => b ? ok(b) : ko(new Error('Export impossible.')), 'image/png'));
}

async function download() {
	const url = URL.createObjectURL(await exportBlob(false));
	const a = document.createElement('a');
	const now = new Date(), two = (n) => String(n).padStart(2, '0');
	a.href = url;
	a.download = `dessin-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}h${two(now.getMinutes())}.png`;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function upload() {
	if (sentUrl) return sentUrl;
	let response;
	const blob = await exportBlob(true);
	try { response = await fetch(API + '/', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob }); }
	catch (e) { throw new Error('L’hébergement des dessins ne répond pas.'); }
	const data = await response.json().catch(() => ({}));
	if (!response.ok || !data.url) throw new Error(data.error || 'Le dessin n’a pas pu être envoyé.');
	return data.url;
}

// Bulle qui flotte quelques secondes par-dessus la page. Avec action, elle est cliquable.
function toast(text, icon, action) {
	const box = $('toast');
	box.innerHTML = icon ? UIIcon(icon) : '';
	box.append(text);
	box.classList.toggle('action', !!action);
	box.onclick = action || null;
	box.classList.add('visible');
	clearTimeout(toast.timer);
	toast.timer = setTimeout(hideToast, action ? 10000 : icon ? 2000 : 5000);
}

function hideToast() {
	$('toast').classList.remove('visible', 'action');
	$('toast').onclick = null;
}

const linkCopied = () => toast('Lien copié', 'checkmark');

async function copyLink() {
	if (sending || isEmpty()) return;
	sending = true;
	refreshButtons();
	const version = ops.length + JSON.stringify([ops[ops.length - 1], state.format, state.background, state.backgroundColor]);
	const pending = upload();
	// Safari exige que la copie démarre pendant le clic : on lui donne la promesse du lien
	let copied = Promise.resolve(false);
	if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
		try {
			const text = pending.then((url) => new Blob([url], { type: 'text/plain' }));
			copied = navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]).then(() => true, () => false);
		} catch (e) { }
	}
	try {
		const url = await pending;
		let ok = await copied;
		if (!ok) ok = await navigator.clipboard.writeText(url).then(() => true, () => false);
		// Dessin modifié pendant l'envoi : le lien affiché reste celui de la version envoyée
		if (version === ops.length + JSON.stringify([ops[ops.length - 1], state.format, state.background, state.backgroundColor])) sentUrl = url;
		if (ok) linkCopied();
		// Copie refusée par le navigateur : un appui sur la bulle relance la copie
		else toast('Appuyez ici pour copier le lien', 'document.on.document', () =>
			navigator.clipboard.writeText(url).then(linkCopied, () => { hideToast(); prompt('Lien du dessin', url); }));
	} catch (e) {
		toast(e.message);
	}
	sending = false;
	refreshButtons();
}

/* ---------- Démarrage ---------- */

function restoreDraft() {
	try {
		const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
		if (!draft || !Array.isArray(draft.ops)) return;
		ops = draft.ops;
		if (FORMATS[draft.format]) state.format = draft.format;
		if (draft.background === 'none') state.background = 'none';
		if (/^#[0-9A-F]{6}$/.test(draft.backgroundColor)) state.backgroundColor = draft.backgroundColor;
	} catch (e) { }
}

document.querySelectorAll('[data-icon]').forEach((b) => { b.innerHTML = UIIcon(b.dataset.icon); });
document.querySelectorAll('[data-tool]').forEach((b) => {
	b.addEventListener('click', () => setTool(b.dataset.tool));
});
COLORS.forEach((color) => {
	const b = document.createElement('button');
	b.type = 'button';
	b.dataset.color = color;
	b.style.setProperty('--swatch', color);
	b.setAttribute('aria-label', 'Couleur ' + color);
	b.addEventListener('click', () => setColor(color));
	$('palette').append(b);
});

$('undoButton').addEventListener('click', undo);
$('redoButton').addEventListener('click', redo);
$('clearButton').addEventListener('click', () => { const op = { t: 'clear' }; applyOp(op); commit(op); });
$('downloadButton').addEventListener('click', download);
$('linkButton').addEventListener('click', copyLink);
$('size').addEventListener('input', () => { fillSlider(); state.sizes[state.tool] = Number($('size').value); });
$('format').addEventListener('change', () => { state.format = $('format').value; setFormat(); changed(); });
$('background').addEventListener('change', () => { state.background = $('background').value; setBackground(); changed(); });
bindColor($('color'), $('colorHex'), setColor);
bindColor($('backgroundColor'), $('backgroundHex'), (c) => { state.backgroundColor = c; setBackground(); changed(); });

document.addEventListener('keydown', (e) => {
	if (e.target.matches('input[type="text"]')) return;
	const key = e.key.toLowerCase();
	if (e.ctrlKey || e.metaKey) {
		if (key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
		else if (key === 'y') { e.preventDefault(); redo(); }
		return;
	}
	const tool = { b: 'pen', h: 'highlighter', e: 'eraser', g: 'fill' }[key];
	if (tool && !stroke) setTool(tool);
});

// Pas de rechargement automatique pendant un tracé ou un envoi (le brouillon est conservé)
window.FreshCanReload = () => !stroke && !sending;

$('linkButton').hidden = !API;
restoreDraft();
setBackground();
setFormat();
setTool('pen');
setColor('#000000');
refreshButtons();
new ResizeObserver(fitSheet).observe($('stage'));
