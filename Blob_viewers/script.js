// Blob viewers : overlay
// Chaque viewer qui écrit dans le chat reçoit un petit blob animé qui vit en bas de l'écran.
// Les réglages viennent de settings/settings.json (valeurs par défaut, bornes, conditions)
// et de l'URL. Aucune valeur par défaut n'est redéfinie ici.
'use strict';

const canvas = document.getElementById('canvas');
const x = canvas.getContext('2d');
const oc = document.createElement('canvas');          // calque basse résolution du style Pixel
const ox = oc.getContext('2d');

let ws = null;      // réglages (module commun WidgetSettings)
let V = {};         // valeurs des réglages
let W = 1920, H = 1080, G = 1000, XMIN = 0, XMAX = 1920;

const PI = Math.PI, TAU = PI * 2, N = 30, R = Math.random;
const BASE = 40;    // taille de référence du dessin : un blob est dessiné à cette taille puis agrandi

///////////////
// RÉFÉRENCE //
///////////////

const up = t => Math.max(0, -Math.sin(t)), dn = t => Math.max(0, Math.sin(t));
// Formes du corps : rayon selon l'angle (le corps reste mou quelle que soit la forme)
const SHAPES = {
	rond: { a: [1, 1], R: t => 1 },
	goutte: { a: [.92, 1.05], R: t => 1 + .6 * up(t) ** 5 },
	onigiri: { a: [1.08, 1], R: t => 1 + .15 * Math.cos(3 * (t + PI / 2)) },
	etoile: { a: [1, 1], R: t => 1 + .17 * Math.cos(5 * (t + PI / 2)) },
	cube: { a: [1, .95], R: t => .92 / Math.pow(Math.abs(Math.cos(t)) ** 4 + Math.abs(Math.sin(t)) ** 4, .25) },
	mochi: { a: [1.4, .72], R: t => 1 },
	poire: { a: [1, 1.08], R: t => 1 + .22 * dn(t) ** 2 - .12 * up(t) }
};
const SHAPE_IDS = { rond: 'shapeRond', goutte: 'shapeGoutte', onigiri: 'shapeOnigiri', etoile: 'shapeEtoile', cube: 'shapeCube', mochi: 'shapeMochi', poire: 'shapePoire' };
const HEAD_IDS = { aucune: 'headAucune', chat: 'headChat', lapin: 'headLapin', antenne: 'headAntenne', pousse: 'headPousse', cornes: 'headCornes' };
const PATTERN_IDS = { 0: 'patternVentre', 1: 'patternBas', 2: 'patternNoyau' };
const CUT_IDS = { poire: 'gemPoire', emeraude: 'gemEmeraude', coeur: 'gemCoeur', ovale: 'gemOvale' };
const DISCO_IDS = { rond: 'discoRond', coeur: 'discoCoeur', etoile: 'discoEtoile', cube: 'discoCube' };
const SKEL_IDS = { crane: 'skelCrane', radio: 'skelRadio', fleuri: 'skelFleuri' };
const STYLE_LIST = ['standard', 'pixel', 'photo', 'neon', 'bonbon', 'crayon', 'aquarelle', 'pierre', 'disco', 'saison', 'squelette', 'astro'];
// Personnalités : poids de chaque comportement
const PERS = {
	energique: { saut: 4, tourne: 2, danse: 2, roule: 1, regarde: 1 },
	paresseux: { dodo: 3, glisse: 3, regarde: 2, flaque: 2 },
	curieux: { regarde: 3, glisse: 2, saut: 2, roule: 1 },
	joueur: { roule: 3, saut: 2, tourne: 2, flaque: 2, danse: 1 },
	timide: { regarde: 2, glisse: 3, flaque: 2, dodo: 1 }
};
const PERS_IDS = Object.keys(PERS);
const BEH_IDS = { saut: 'behSaut', roule: 'behRoule', glisse: 'behGlisse', tourne: 'behSalto', danse: 'behDanse', dodo: 'behSieste', flaque: 'behFlaque', regarde: 'behRegarde' };
const PALETTES = {
	pastel: ['#F7A8C4', '#A8D8F7', '#B8E6A0', '#F7D8A0', '#CDB8F7', '#F7B8A0', '#A0E6D8', '#F7C8E8'],
	vif: ['#FF5C8A', '#3DA9FC', '#5BD45B', '#FFC233', '#9B6BFF', '#FF7A3D', '#22D3C5', '#FF4FD8']
};
const PLATFORM_ICONS = {};
['twitch', 'kick', 'youtube', 'tiktok'].forEach(p => { PLATFORM_ICONS[p] = LoadImage(`icons/platforms/${p}.png`); });
const PLATFORM_COLORS = { twitch: '#9146FF', kick: '#53FC18', youtube: '#FF0033', tiktok: '#25F4EE' };
// Paliers de cheers : [bits minimum, couleur, côtés, image]
const TIERS = [[1, '#9CA3AF', 3, ''], [100, '#A970FF', 3, 'icons/cheers/100.png'], [1000, '#1DB9A6', 5, 'icons/cheers/1000.png'],
	[5000, '#3D7BFF', 6, 'icons/cheers/5000.png'], [10000, '#FF3B47', 10, 'icons/cheers/10000.png']];
TIERS.forEach(t => { if (t[3]) LoadImage(t[3]); });

// Configuration dérivée des réglages (recalculée à chaque changement)
let CFG = {};
// Blague de la commu : ArianeMaybe est crème et brun, pas du rose de son pseudo.
// Ce n'est pas un réglage : pour l'enlever, supprimer la ligne ci-dessous.
// (Une récompense « Nouvelle couleur » peut quand même la recolorer pendant le live.)
const GAG_COLORS = {
	arianemaybe: ['#eae9ca', '#8c7645']
};
function GagColors(b) { return GAG_COLORS[b.login] || GAG_COLORS[String(b.name).toLowerCase()] || null; }
// Changements gagnés avec les points de chaîne : gardés pour toute la durée du live (même si le blob part et revient)
const overrides = new Map();
function Override(b) { return overrides.get(b.key) || {}; }

function BuildConfig() {
	const v = V, pick = (map) => Object.keys(map).filter(k => v[map[k]] !== false);
	const styles = STYLE_LIST.filter(s => v['style' + s[0].toUpperCase() + s.slice(1)] === true);
	const now = new Date(), m = now.getMonth() + 1, d = now.getDate();
	let season = v.season;
	if (season === 'auto') season = m === 10 ? 'halloween' : (m >= 3 && m <= 5) ? 'printemps' : (m >= 6 && m <= 9) ? 'ete' : 'hiver';
	const behaviors = pick(BEH_IDS);
	CFG = {
		styles: styles.length ? styles : ['standard'],
		halloween: v.halloweenAuto && ((m === 10 && d >= 25) || (m === 11 && d <= 2)),
		shapes: pick(SHAPE_IDS), heads: pick(HEAD_IDS), patterns: pick(PATTERN_IDS).map(Number),
		cuts: pick(CUT_IDS), discos: pick(DISCO_IDS), skels: pick(SKEL_IDS), behaviors, season,
		hug: v.behCalin !== false,
		spd: v.speed / 50, jmp: v.jumpFrequency / 50, soft: v.softness / 60,
		stiff: .5 + v.bounciness / 100, act: v.activity / 100,
		scale: v.blobSize / BASE,
		ignored: SplitList(v.ignoredUsers),
		custom: String(v.customColors || '').split(',').map(c => c.trim()).filter(c => HexToHSL(c))
	};
	if (!CFG.shapes.length) CFG.shapes = ['rond'];
	if (!CFG.heads.length) CFG.heads = ['aucune'];
	if (!CFG.patterns.length) CFG.patterns = [-1];
	if (!CFG.cuts.length) CFG.cuts = ['poire'];
	if (!CFG.discos.length) CFG.discos = ['rond'];
	if (!CFG.skels.length) CFG.skels = ['crane'];
}

/////////////
// LA SCÈNE //
/////////////

let NOW = 0;                    // horloge de la scène (secondes)
const blobs = [], parts = [], tasks = [];
const flakes = Array.from({ length: 60 }, () => ({ x: R(), y: R(), s: 1 + R() * 2.2, v: .03 + R() * .05, r: R() * TAU }));
let quake = 0, party = 0, partyMax = 0;

function Resize() {
	const dpr = window.devicePixelRatio || 1, iw = window.innerWidth || 1920, ih = window.innerHeight || 1080;
	// Aperçu de la page de paramétrage : la scène est calculée comme une source de 1920 px de large,
	// puis réduite au cadre, pour que les tailles soient les mêmes qu'en live dans OBS
	const vs = ws && ws.demo ? iw / 1920 : 1;
	W = iw / vs; H = ih / vs;
	canvas.width = Math.round(iw * dpr); canvas.height = Math.round(ih * dpr);
	canvas.style.width = iw + 'px'; canvas.style.height = ih + 'px';
	x.setTransform(dpr * vs, 0, 0, dpr * vs, 0, 0);
	UpdateGround();
}
function UpdateGround() {
	const label = V.showName ? V.nameSize * 1.5 + 14 : 6;
	G = H - V.groundHeight - label;
	let a = 0, b = 1;
	if (V.zone === 'left') b = .5;
	else if (V.zone === 'right') a = .5;
	else if (V.zone === 'custom') { a = Math.min(V.zoneStart, V.zoneEnd) / 100; b = Math.max(V.zoneStart, V.zoneEnd) / 100; }
	XMIN = W * a; XMAX = W * b;
	if (XMAX - XMIN < 40) XMAX = XMIN + 40;
}
function Schedule(delay, fn) { tasks.push({ t: NOW + delay, fn }); }
function Live() { return blobs.filter(b => !b.ban && !b.leave && !b.dead); }

// Couleur principale d'un viewer
function BaseColor(b) {
	let hex = null;
	const o = Override(b), imp = GagColors(b);
	if (o.color) return HexToHSL(o.color);
	if (imp) return HexToHSL(imp[0]);
	if (V.colorSource === 'unique') hex = V.uniqueColor;
	else if (V.colorSource === 'pseudo' && b.rawColor) hex = b.rawColor;
	if (!hex) {
		const list = V.palette === 'perso' && CFG.custom.length ? CFG.custom : PALETTES[V.palette] || PALETTES.pastel;
		hex = list[b.h % list.length];
	}
	let [hh, ss, ll] = HexToHSL(hex) || [330, 70, 65];
	if (V.colorSource === 'pseudo' && b.rawColor && V.softenColors) {
		ss = Math.max(45, Math.min(85, ss));
		ll = Math.max(55, Math.min(70, ll + 8));
	}
	return [hh, ss, ll];
}
function ApplyColors(b) {
	[b.hh0, b.ss, b.ll] = BaseColor(b); b.hh = b.hh0;
	const o = Override(b), imp = GagColors(b);
	b.second = o.color ? (o.second || '') : imp ? imp[1] : '';
	b.exact = !!(o.color || imp);   // couleurs gagnées ou du gag : chaque style les respecte telles quelles
}

// Style d'un viewer selon la répartition choisie
function StyleFor(b) {
	const o = Override(b);
	if (o.style && STYLE_LIST.includes(o.style)) return o.style;
	if (CFG.halloween) return 'squelette';
	let s;
	if (V.styleSplit === 'plateforme') s = V[{ twitch: 'styleTwitchPlatform', kick: 'styleKickPlatform', youtube: 'styleYouTubePlatform', tiktok: 'styleTikTokPlatform' }[b.plat]];
	else if (V.styleSplit === 'role') s = V[{ streamer: 'styleStreamerRole', mod: 'styleModRole', vip: 'styleVipRole', sub: 'styleSubRole' }[b.role] || 'styleViewerRole'];
	else s = CFG.styles[b.h2 % CFG.styles.length];
	if (s === 'photo' && b.noAvatar) s = 'standard';
	return STYLE_LIST.includes(s) ? s : 'standard';
}
// Traits tirés du pseudo parmi ceux autorisés
function ApplyLook(b) {
	const h = b.h, L = (list, k) => list[(h >>> k) % list.length];
	b.shn = L(CFG.shapes, 0); b.sh = SHAPES[b.shn];
	b.ear = L(CFG.heads, 7); b.pat = L(CFG.patterns, 10);
	b.cut = L(CFG.cuts, 13); b.dcut = L(CFG.discos, 15); b.skv = L(CFG.skels, 17);
	b.aqv = V.aquaVariant === 'couches' ? 0 : V.aquaVariant === 'depot' ? 1 : (h >>> 19) & 1;
	b.pers = PERS_IDS[(h >>> 4) % PERS_IDS.length];
	b.big = (h >>> 12) & 1;
	b.r = 20 * (V.sizeVariation ? .85 + ((h >>> 20) % 8) / 20 : 1) * (b.role === 'sub' && V.subMark === 'taille' ? 1.15 : 1);
	if (!b.relook) b.style = StyleFor(b);
	ApplyColors(b);
	if (b.style === 'photo' || CFG.styles.includes('photo')) FetchAvatar(b);
}
async function FetchAvatar(b) {
	if (b.avatarAsked) return;
	b.avatarAsked = true;
	const url = await GetAvatarURL(b.plat, b.login, b.avatarUrl);
	if (!url) { b.noAvatar = true; if (b.style === 'photo') b.style = StyleFor(b); return; }
	b.img = LoadImage(url);
	b.img.addEventListener('error', () => { b.noAvatar = true; if (b.style === 'photo' && !b.relook) b.style = StyleFor(b); });
}

// Nouveau blob (sky : il tombe du ciel)
function MakeBlob(u, sky = true) {
	const h = HashString(u.login || u.name), h2 = HashString((u.login || u.name) + '#style');
	const b = {
		key: u.key, login: u.login, uid: u.uid || '', name: u.name, plat: u.plat, role: u.role || 'viewer', rawColor: u.color || '', avatarUrl: u.avatar || '',
		h, h2, seed: (h % 997) / 97,
		x: XMIN + 40 + R() * Math.max(10, XMAX - XMIN - 80), y: 0, vx: 0, vy: 0,
		sq: 0, sv: 0, rot: 0, rotV: 0, melt: 0, mt: 0, dir: R() < .5 ? -1 : 1, look: 0, blink: R() * 3,
		state: 'idle', st: R(), ph: 0, talk: 0, bubble: false, txt: '', grow: 0, giant: 0, rainbow: 0, relook: 0, cata: 0,
		d: new Float32Array(N), dv: new Float32Array(N), last: NOW, to: 0, ban: 0, alpha: 1, leave: 0, leaveMode: '', sleepy: false, dead: false, p: null, hug: 0
	};
	b.S = CFG.scale; b.demo = !!u.demo; if (b.demo) b.avatarAsked = true;
	ApplyLook(b);
	if (sky) Arrive(b);
	blobs.push(b);
	// Trop de blobs : on fait partir celui qui n'a pas parlé depuis le plus longtemps
	const live = Live();
	if (live.length > V.maxBlobs) {
		const old = live.filter(o => o.role !== 'streamer' && o !== b).sort((a, c) => a.last - c.last)[0];
		if (old) Leave(old);
	}
	return b;
}
// Arrivée d'un nouveau blob, selon le réglage « Arrivée des blobs »
function Arrive(b) {
	let mode = V.spawnAnimation;
	if (mode === 'hasard') mode = ['ciel', 'pop', 'cote', 'catapulte'][Math.floor(R() * 4)];
	const S = CFG.scale;
	if (mode === 'pop') {
		// Il apparaît sur place : il grossit d'un coup avec un petit rebond et des étincelles
		b.appear = .001;
		for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; P({ x: b.x, y: G - b.r * S, txt: '\u2726', vx: Math.cos(a) * 90 * S, vy: Math.sin(a) * 90 * S - 20, col: HSL(b.hh, b.ss, 80), size: 14 * Math.sqrt(S), life: .8, max: .8 }); }
	} else if (mode === 'cote') {
		// Il débarque par le bord le plus proche et sautille jusqu'à sa place
		const left = b.x < (XMIN + XMAX) / 2;
		b.enterX = b.x; b.x = left ? XMIN - 60 * S : XMAX + 60 * S; b.dir = left ? 1 : -1;
	} else if (mode === 'catapulte') {
		// Il est projeté depuis le bas de l'écran, hors champ, en tournant sur lui-même
		const target = b.x, h = (H * (.35 + R() * .2)) / S, below = (H - G) / S + 50;
		b.y = below; b.rising = true;
		b.vy = -Math.sqrt(2 * 1150 * (h + below));
		const flight = (-b.vy + Math.sqrt(2 * 1150 * h)) / 1150;
		b.x = target + (R() < .5 ? -1 : 1) * (80 + R() * 160) * S; b.vx = (target - b.x) / flight;
		b.spin = (b.vx >= 0 ? 1 : -1) * TAU * 1.2; b.st = 4;
	} else {
		b.y = -(H / S) - R() * 160;   // il tombe du ciel
	}
}
function FindBlob(u) {
	return blobs.find(b => !b.dead && !b.ban && !b.leave && (b.key === u.key || (u.uid && b.uid === u.uid && b.plat === u.plat)));
}
function Leave(b, mode) { if (!b.leave) { b.leave = .001; b.leaveMode = mode || V.leaveAnimation; b.dir = b.x < (XMIN + XMAX) / 2 ? -1 : 1; } }
function Poke(b, f) { for (let i = 0; i < N; i++) b.dv[i] += (R() - .5) * f; }
function Jump(b, v) { if (b.y >= 0 && !b.rising && !b.to && !b.ban) { b.vy = -v; b.sq = -.3; } }
function Wake(b) { b.sleepy = false; b.last = NOW; if (b.state === 'dodo') { b.state = 'idle'; b.st = 0; } }
// Particule (positions en pixels de l'écran)
function P(o) { parts.push(Object.assign({ vx: 0, vy: -30, life: 1.4, max: 1.4, g: 0, rot: 0, vr: 0, kind: 'txt', s: 4 }, o)); }
// Position à l'écran d'un point du dessin du blob (unités de dessin au-dessus du sol)
function ScreenY(b, localY) { return G + (b.y + localY) * b.S; }

///////////////////
// COMPORTEMENTS //
///////////////////

function Pick(b) {
	b.state = 'idle'; b.mt = 0; b.ph = 0;
	b.st = (2 + R() * 3) * (1.6 - CFG.act);
	if (R() < .3) b.dir *= -1;
	if (CFG.hug && R() < .14) {
		const p = blobs.find(o => o !== b && o.state === 'idle' && !o.to && !o.sleepy && !o.ban && !o.leave && !o.cata && o.y >= 0 && Math.abs(o.x - b.x) < 170 * CFG.scale);
		if (p) { b.state = p.state = 'calin'; b.p = p; p.p = b; b.st = p.st = 3.5; return; }
	}
	const base = V.personalities ? PERS[b.pers] : { saut: 1, roule: 1, glisse: 1, tourne: 1, danse: 1, dodo: 1, flaque: 1, regarde: 1 };
	const w = {};
	for (const k in base) if (CFG.behaviors.includes(k) && !(k === 'saut' && CFG.jmp <= 0)) w[k] = base[k];
	w.idle = (1 - CFG.act) * 6 + .01;
	let tot = 0; for (const k in w) tot += w[k];
	let r = R() * tot;
	for (const k in w) { r -= w[k]; if (r <= 0) { b.state = k; break; } }
	if (b.state === 'tourne') { b.vy = -440; b.sq = -.3; b.rotV = b.dir * TAU / .8; b.st = 1.6; }
	if (b.state === 'flaque') { b.st = 3.2; b.ph = 1; }
}

function Explode(b) {
	const st = b.style, col = HSL(b.hh, b.ss, b.ll), n = st === 'squelette' ? 8 : 22, cy = ScreenY(b, -b.r);
	for (let k = 0; k < n; k++) {
		const a = -PI * R(), sp = (120 + R() * 260) * Math.sqrt(b.S), o = { x: b.x + (R() - .5) * b.r * b.S, y: cy + (R() - .5) * b.r * b.S, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, g: 900 * Math.sqrt(b.S), life: 2.4, max: 2.4, bounce: .35, rot: 0, vr: (R() - .5) * 12, col, s: (3 + R() * 4) * b.S };
		if (st === 'pixel') o.kind = 'sq';
		else if (st === 'squelette') { o.kind = 'bone'; o.s = b.r * (.5 + R() * .5) * b.S; }
		else if (st === 'pierre' || st === 'disco') o.kind = 'shard';
		else o.kind = 'drop';
		parts.push(o);
	}
}
function Smoke(b) {
	for (let k = 0; k < 14; k++) P({ kind: 'puff', x: b.x + (R() - .5) * b.r * 1.6 * b.S, y: ScreenY(b, -b.r * R() * 2), vx: (R() - .5) * 60, vy: -20 - R() * 40, s: (6 + R() * 8) * b.S, life: .9, max: .9 });
}

function Update(b, dt, t) {
	b.S = CFG.scale * (1 + .8 * Math.min(1, b.giant));
	b.blink -= dt; if (b.blink < 0) b.blink = 2 + R() * 3;
	b.talk = Math.max(0, b.talk - dt); b.grow = Math.max(0, b.grow - dt);
	// Effets de récompenses qui durent
	if (b.giant > 0) b.giant = Math.max(0, b.giant - dt);
	if (b.pride > 0) b.pride = Math.max(0, b.pride - dt);
	if (b.rainbow > 0) { b.rainbow -= dt; b.hh = b.hh0 + t * 160; if (b.rainbow <= 0) { b.rainbow = 0; b.hh = b.hh0; } }
	if (b.relook > 0) { b.relook -= dt; if (b.relook <= 0) { b.relook = 0; Smoke(b); b.style = StyleFor(b); Poke(b, 1.5); } }
	if (b.ban) { b.ban += dt; b.sq = Math.sin(b.ban * 40) * .06; if (b.ban > 1) { if (V.banExplode) Explode(b); b.dead = true; } return; }
	const spd = CFG.spd * b.S;
	if (b.leave) {
		b.leave += dt;
		if (b.leaveMode === 'sortie') {
			b.mt = 0; b.ph -= dt; if (b.y >= 0 && b.ph <= 0) { b.vy = -200; b.sq = -.25; b.ph = .25; }
			b.x += b.dir * 140 * dt * b.S;
			if (b.x < XMIN - 80 * b.S || b.x > XMAX + 80 * b.S || b.leave > 12) b.dead = true;
		} else if (b.leaveMode === 'pop') {
			b.grow = 3; b.alpha = Math.max(0, 1 - b.leave / .35);
			if (b.leave > .35 && !b.popped) { b.popped = true; Confetti(b.x, ScreenY(b, -b.r), 14, b.S); }
			if (b.leave > .4) b.dead = true;
		} else { b.mt = 1; b.alpha = Math.max(0, 1 - (b.leave - .6) / .8); if (b.leave > 1.5) b.dead = true; }
	} else if (!b.to) {
		const idle = NOW - b.last;
		if (V.leaveIdle && idle > V.leaveDelay * 60 && b.role !== 'streamer') Leave(b);
		else if (V.sleepIdle && idle > V.sleepDelay * 60 && !b.sleepy && b.state !== 'calin' && !b.cata) { b.sleepy = true; b.state = 'dodo'; b.st = 1e9; }
	}
	if (b.appear) { b.appear += dt; if (b.appear > .5) { b.appear = 0; Poke(b, 1.2); } }
	if (b.enterX !== undefined) {
		b.ph -= dt; if (b.y >= 0 && b.ph <= 0) { b.vy = -200; b.sq = -.25; b.ph = .22; }
		b.x += b.dir * 300 * dt * b.S; b.state = 'idle'; b.st = 1;
		if ((b.dir > 0 && b.x >= b.enterX) || (b.dir < 0 && b.x <= b.enterX)) { b.x = b.enterX; b.enterX = undefined; }
	}
	if (b.spin && b.y < 0) b.rot += b.spin * dt;   // rotation pendant la catapulte d'arrivée
	b.st -= dt;
	if (b.to > 0) {
		b.to -= dt; b.state = 'to';
		if (b.to <= 0) { b.to = 0; b.state = 'idle'; b.st = .5; b.vy = -280; b.sq = -.3; Poke(b, 1.5); for (let k = 0; k < 8; k++) P({ x: b.x, y: ScreenY(b, -b.r * 2), txt: '\u2726', vx: (R() - .5) * 120, vy: -60 - R() * 60, col: HSL(b.hh, b.ss, 75), size: 16 * Math.sqrt(b.S) }); }
	}
	// Catapulte : écrasé comme un ressort, puis projeté vers l'autre bord
	if (b.cata) {
		b.cata += dt;
		if (b.cata < .45) { b.sq = .45; b.sv = 0; }
		else if (!b.launched) { b.launched = true; const target = b.x < (XMIN + XMAX) / 2 ? XMAX - 60 * b.S : XMIN + 60 * b.S; b.vy = -650; b.vx = (target - b.x) / 1.13; b.rotV = Math.sign(b.vx || 1) * TAU * 1.5; b.sq = -.5; }
		else if (b.y < 0) b.rot += b.rotV * dt;
	}
	if (!b.to && !b.leave && !b.cata && b.st <= 0 && b.y >= 0) {
		if (b.state === 'calin' && b.p) { b.p.state = 'idle'; b.p.st = 0; b.p.p = null; }
		b.p = null;
		if (party > 0) { b.state = 'danse'; b.st = 1; } else Pick(b);
	}
	const S = b.state; b.look = b.dir * .5;
	if (!b.cata && !(b.leave && b.leaveMode === 'sortie')) {
		if (S === 'saut') { b.ph -= dt; if (b.y >= 0 && b.ph <= 0) { b.vy = -190 - R() * 70; b.sq = -.25; b.ph = (.2 + R() * .35) / Math.max(.15, CFG.jmp); } if (b.y < 0) b.x += b.dir * 55 * dt * spd; }
		if (S === 'glisse') { b.x += b.dir * 26 * dt * spd; b.sq = .08 * Math.sin(t * 9 + b.seed); b.sv = 0; }
		if (S === 'roule') { const v = 70 * spd; b.x += b.dir * v * dt; b.rot += b.dir * v / (b.r * 1.05 * b.S) * dt; }
		if (S === 'tourne' && b.y < 0) { b.rot += b.rotV * dt; b.x += b.dir * 35 * dt * spd; }
		if (S === 'danse') { b.rot = .3 * Math.sin(t * 7 + b.seed); b.ph -= dt; if (b.y >= 0 && b.ph <= 0) { b.vy = -140; b.ph = .45; P({ x: b.x + (R() - .5) * 30 * b.S, y: ScreenY(b, -b.r * 2.4), txt: '\u266A', col: HSL(b.hh, b.ss, 80), size: 16 * Math.sqrt(b.S) }); } }
		if (S === 'dodo') { b.ph -= dt; if (b.ph <= 0) { b.ph = 1.1; P({ x: b.x + b.r * .6 * b.S, y: ScreenY(b, -b.r * 2), txt: 'z', vx: 12, col: '#cfd3ff', life: 2, max: 2, size: 16 * Math.sqrt(b.S) }); } }
		if (S === 'regarde') b.look = Math.sin(t * 1.7 + b.seed) * 1.2;
		if (S === 'flaque') { b.mt = b.st > 1 ? 1 : 0; if (b.st <= 1 && b.ph) { b.ph = 0; b.vy = -260; b.sq = -.35; Poke(b, 1.2); } }
	}
	if (S === 'calin' && b.p) {
		const p = b.p, sg = Math.sign(b.x - p.x) || 1, gap = (b.r * b.sh.a[0] * b.S + p.r * p.sh.a[0] * p.S) * .92, tx = p.x + sg * gap;
		b.dir = -sg; b.look = -sg;
		if (Math.abs(b.x - tx) > 2) { b.x += Math.sign(tx - b.x) * 40 * dt * b.S; b.hug = 0; }
		else { b.sq = .12 * Math.sin(t * 6); b.sv = 0; b.hug = 1; b.ph -= dt; if (b.ph <= 0 && sg > 0) { b.ph = .5; P({ x: (b.x + p.x) / 2, y: ScreenY(b, -b.r * 2.4), txt: '\u2665', col: '#ff6b8f', size: 16 * Math.sqrt(b.S) }); } }
	} else b.hug = 0;
	if (!['roule', 'tourne', 'danse'].includes(S) && b.y >= 0 && !b.cata) { const tg = Math.round(b.rot / TAU) * TAU; b.rot += (tg - b.rot) * Math.min(1, dt * 7); }
	// Physique verticale (unités de dessin)
	b.vy += 1150 * dt; b.y += b.vy * dt; b.x += b.vx * dt;
	if (b.rising && b.vy < 0 && b.y < 0) b.rising = false;   // il a passé le sol en montant
	if (b.y > 0 && !b.rising) {
		if (b.spin) { b.spin = 0; b.rot = 0; b.vx = 0; Live().forEach(o => { if (o !== b && Math.abs(o.x - b.x) < 120 * CFG.scale) Jump(o, 200); }); }
		if (b.vy > 180) { b.sq = .42 * Math.min(1, b.vy / 520); Poke(b, b.vy / 350); }
		if (b.cata && b.launched) {
			b.cata = 0; b.launched = false; b.vx = 0; b.st = .5; b.sq = .5; Poke(b, 2.5); b.rot = 0;
			Live().forEach(o => { if (o !== b && Math.abs(o.x - b.x) < 160 * CFG.scale) Jump(o, 260); });
		}
		b.y = 0; b.vy = 0;
	}
	b.melt += (b.mt - b.melt) * Math.min(1, dt * (b.mt ? 3 : 9));
	const k = 260 * CFG.stiff, damp = 11 * (1.5 - CFG.stiff * .6);
	b.sv += (-b.sq * k - b.sv * damp) * dt; b.sq += b.sv * dt;
	const rig = (b.style === 'pierre' || b.style === 'disco') ? .4 : 1;
	for (let i = 0; i < N; i++) { b.dv[i] += (-b.d[i] * 180 * CFG.stiff - b.dv[i] * 7) * dt; b.d[i] += b.dv[i] * dt * rig; b.d[i] = Math.max(-.3, Math.min(.3, b.d[i])); }
	const m = 30 * b.S;
	if (!b.leave && !b.cata && b.enterX === undefined && !b.rising && !b.spin) { if (b.x < XMIN + m) { b.x = XMIN + m; b.dir = 1; } if (b.x > XMAX - m) { b.x = XMAX - m; b.dir = -1; } }
}

////////////
// DESSIN //
////////////

// Mesures du blob en unités de dessin (le sol est en 0, le centre du corps en cy)
function Metrics(b, t) {
	const rigid = (b.style === 'pierre' || b.style === 'disco') ? .5 : 1, s = 1 + b.sq * rigid * CFG.soft, m = b.melt;
	const ap = b.appear ? Math.min(1, b.appear / .5) : 1, pop = ap < 1 ? Math.max(.01, 1 - Math.pow(1 - ap, 3) + Math.sin(ap * PI) * .25) : 1;
	const Rr = b.r * pop * (1 + .45 * Math.min(1, b.grow)) * (b.ban ? 1 + b.ban * .5 : 1), br = b.state === 'dodo' ? 1 + .04 * Math.sin(t * 2.2) : 1;
	const syE = s * (1 - .64 * m) * br, sxE = (1 / Math.sqrt(Math.max(.35, s))) * (1 + .8 * m);
	const ax = b.sh.a[0] * Rr * sxE, ay = b.sh.a[1] * Rr * syE, Rb = b.sh.R(PI / 2), Rt = b.sh.R(-PI / 2);
	return { R: Rr, ax, ay, cy: -ay * Rb, top: -ay * Rt, bot: ay * Rb, fy: -ay * .12, sep: Math.min(ax * .38, Rr * .42), face: 'std', ink: '#2A2030', post: null };
}
function Noise(a, sd, amp, t) { return 1 + amp * (.6 * Math.sin(3 * a + sd * 1.7 + t * .25) + .35 * Math.sin(5 * a + sd * 3.1 - t * .18) + .22 * Math.sin(9 * a + sd * 5.3 + t * .1) + .12 * Math.sin(15 * a + sd * 7)); }
// Contour mou du corps (coordonnées centrées sur le corps)
function BodyPath(c, b, M, o = {}) {
	const sc = o.sc || 1, dx = o.dx || 0, dy = o.dy || 0, lim = M.bot - b.y, p = [];
	for (let i = 0; i < N; i++) {
		const th = i / N * TAU, k = b.sh.R(th) * (1 + b.d[i]) * sc * (o.nz !== undefined ? Noise(th, o.nz, .075, o.t || 0) : 1);
		p.push([dx + Math.cos(th) * k * M.ax, Math.min(lim, dy + Math.sin(th) * k * M.ay)]);
	}
	c.beginPath();
	const L = p.length;
	c.moveTo((p[L - 1][0] + p[0][0]) / 2, (p[L - 1][1] + p[0][1]) / 2);
	for (let i = 0; i < L; i++) { const a = p[i], n = p[(i + 1) % L]; c.quadraticCurveTo(a[0], a[1], (a[0] + n[0]) / 2, (a[1] + n[1]) / 2); }
	c.closePath();
}
// Couleurs du blob (grises pendant un timeout)
function Colors(b) {
	const gr = b.to > 0;
	let B2;
	if (gr) B2 = HSL(0, 0, 74);
	else if (b.second) { const f = HexToHSL(b.second); B2 = HSL(f[0], f[1], f[2]); }
	else if (V.secondColor === 'ton') B2 = HSL(b.hh, b.ss - 10, b.ll + 16);
	else if (V.secondColor === 'complementaire') B2 = HSL(b.hh + 180, b.ss - 15, b.ll + 10);
	else if (V.secondColor === 'fixe') { const f = HexToHSL(V.secondFixed) || [0, 0, 100]; B2 = HSL(f[0], f[1], f[2]); }
	else B2 = HSL(b.hh + 42, b.ss, b.ll + 10);
	return { A: gr ? HSL(0, 0, 62) : HSL(b.hh, b.ss, b.ll), D: gr ? HSL(0, 0, 35) : HSL(b.hh, b.ss, b.ll - 25), B2, gr, alpha: 1 - V.jelly / 100 };
}
function Shine(c, M, a = .55) { if (!V.shine) return; c.fillStyle = `rgba(255,255,255,${a})`; c.beginPath(); c.ellipse(-M.ax * .45, M.top * .6, M.R * .12, M.R * .22, -.5, 0, TAU); c.fill(); }
function Stroke(c, col, lw) { if (!V.outline) return; c.strokeStyle = col; c.lineWidth = lw; c.stroke(); }
function EarsBack(c, b, M, K) {
	const top = M.top, w = M.ax, r = M.R; c.lineWidth = 2.5; c.strokeStyle = K.D;
	if (b.ear === 'chat') [-1, 1].forEach(d => { c.fillStyle = K.A; c.beginPath(); c.moveTo(d * w * .12, top * .85); c.lineTo(d * w * .55, top * 1.15); c.lineTo(d * w * .82, top * .55); c.closePath(); c.fill(); if (V.outline) c.stroke(); c.fillStyle = K.B2; c.beginPath(); c.moveTo(d * w * .3, top * .84); c.lineTo(d * w * .53, top * 1.04); c.lineTo(d * w * .66, top * .66); c.closePath(); c.fill(); });
	if (b.ear === 'lapin') [-1, 1].forEach(d => { c.save(); c.translate(d * w * .35, top * .85); c.rotate(d * .25); c.fillStyle = K.A; c.beginPath(); c.ellipse(0, -r * .7, r * .24, r * .8, 0, 0, TAU); c.fill(); if (V.outline) c.stroke(); c.fillStyle = K.B2; c.beginPath(); c.ellipse(0, -r * .7, r * .11, r * .55, 0, 0, TAU); c.fill(); c.restore(); });
}
function EarsFront(c, b, M, K) {
	const top = M.top, w = M.ax, r = M.R; c.lineWidth = 2.5; c.strokeStyle = K.D;
	if (b.ear === 'antenne') { c.beginPath(); c.moveTo(0, top); c.quadraticCurveTo(r * .3, top - r * .5, r * .1, top - r * .8); c.stroke(); c.fillStyle = K.B2; c.beginPath(); c.arc(r * .1, top - r * .85, r * .15, 0, TAU); c.fill(); c.stroke(); }
	if (b.ear === 'pousse') { c.strokeStyle = '#4E8A2A'; c.beginPath(); c.moveTo(0, top + 2); c.lineTo(0, top - 8); c.stroke(); c.fillStyle = '#8FD15E'; [-1, 1].forEach(d => { c.beginPath(); c.ellipse(d * 6, top - 10, 7, 3.5, -d * .5, 0, TAU); c.fill(); }); }
	if (b.ear === 'cornes') { c.fillStyle = K.B2; [-1, 1].forEach(d => { c.beginPath(); c.moveTo(d * w * .22, top * .93); c.quadraticCurveTo(d * w * .5, top * 1.18, d * w * .56, top * 1.06); c.lineTo(d * w * .45, top * .84); c.closePath(); c.fill(); c.stroke(); }); }
}
function Pattern(c, b, M, K, t) {
	if (b.pat < 0) return;
	c.save(); BodyPath(c, b, M); c.clip(); c.fillStyle = K.B2; const ax = M.ax, ay = M.ay;
	if (b.pat === 0) { c.beginPath(); c.ellipse(0, M.bot * .5, ax * .62, ay * .5, 0, 0, TAU); c.fill(); }
	if (b.pat === 1) { c.beginPath(); c.moveTo(-ax * 2, ay * .35); for (let i = -8; i <= 8; i++) c.lineTo(i * ax / 5, ay * .35 + Math.sin(i * 1.3 + t * 3) * M.R * .07); c.lineTo(ax * 2, ay * 3); c.lineTo(-ax * 2, ay * 3); c.closePath(); c.fill(); }
	if (b.pat === 2) { c.globalAlpha *= .7; c.beginPath(); c.arc(0, ay * .25, M.R * .4, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.globalAlpha *= .7; for (let i = 0; i < 3; i++) { const p = (t * .4 + i / 3) % 1; c.beginPath(); c.arc(Math.sin(i * 2 + t) * ax * .3, ay * (.6 - p * 1.2), M.R * .06, 0, TAU); c.fill(); } }
	c.restore();
}
function StdBody(c, b, M, t, lw = 2.5) {
	const K = Colors(b); EarsBack(c, b, M, K);
	BodyPath(c, b, M); c.save(); c.globalAlpha *= K.alpha; c.fillStyle = K.A; c.fill(); c.restore();
	Pattern(c, b, M, K, t); BodyPath(c, b, M); Stroke(c, K.D, lw); Shine(c, M); EarsFront(c, b, M, K);
}
function Poly(c, p) { c.beginPath(); c.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) c.lineTo(p[i][0], p[i][1]); c.closePath(); }
function Star(c, px, py, s, a) { if (s <= 0) return; c.fillStyle = `rgba(255,255,255,${a})`; c.beginPath(); c.moveTo(px, py - s); c.quadraticCurveTo(px, py, px + s, py); c.quadraticCurveTo(px, py, px, py + s); c.quadraticCurveTo(px, py, px - s, py); c.quadraticCurveTo(px, py, px, py - s); c.fill(); }
function HeartY(t) { return (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 17) / 29; }

// Pierres précieuses : contour de la taille (le bas de la pierre en 0)
function GemOutline(cut, w, h) {
	const p = [];
	if (cut === 'poire') for (let k = 0; k < 18; k++) { const t = k / 18 * TAU; p.push([w * 1.3 * Math.sin(t) * Math.pow(Math.abs(Math.sin(t / 2)), 1.15), -h * (1 + Math.cos(t)) / 2]); }
	if (cut === 'ovale') for (let k = 0; k < 16; k++) { const t = k / 16 * TAU; p.push([w * Math.sin(t), -h * (1 + Math.cos(t)) / 2]); }
	if (cut === 'coeur') for (let k = 0; k < 24; k++) { const t = k / 24 * TAU; p.push([w * Math.pow(Math.sin(t), 3), -h * HeartY(t)]); }
	if (cut === 'emeraude') { const X = w * .92, c2 = w * .32; [[-X + c2, -h], [X - c2, -h], [X, -h + c2], [X, -c2], [X - c2, 0], [-X + c2, 0], [-X, -c2], [-X, -h + c2]].forEach(q => p.push(q)); }
	return p;
}
function GemCenter(cut, h) { return cut === 'poire' ? -h * .4 : cut === 'coeur' ? -h * .6 : -h / 2; }
function DrawGem(c, cut, w, h, R0, hu, sat, t, seed) {
	const p = GemOutline(cut, w, h), n = p.length, cy = GemCenter(cut, h), la = t * .7 + seed;
	const sh = (a, k, bb = 0) => { const d = Math.cos(a - la); let l = 34 + 36 * Math.max(0, d) ** 2 + ((k * 37) % 13) + bb; if (d > .975) l = 93; return HSL(hu, sat, Math.min(95, l)); };
	const sc = s => p.map(q => [q[0] * s, cy + (q[1] - cy) * s]);
	const tri = (a, b2, d, f) => { c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b2[0], b2[1]); c.lineTo(d[0], d[1]); c.closePath(); c.fillStyle = f; c.fill(); c.stroke(); };
	c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = .8; c.lineJoin = 'round';
	if (cut === 'emeraude') {
		const S = [1, .8, .62, .45];
		for (let r = 0; r < 3; r++) {
			const o = sc(S[r]), q = sc(S[r + 1]);
			for (let k = 0; k < n; k++) { const a = o[k], b2 = o[(k + 1) % n], d = q[(k + 1) % n], e = q[k], ang = Math.atan2((a[1] + b2[1]) / 2 - cy, (a[0] + b2[0]) / 2); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b2[0], b2[1]); c.lineTo(d[0], d[1]); c.lineTo(e[0], e[1]); c.closePath(); c.fillStyle = sh(ang + r * .9, k + r * 3, r * 6); c.fill(); c.stroke(); }
		}
		Poly(c, sc(.45)); c.fillStyle = sh(la + .6, 2, 14); c.fill(); c.stroke();
	} else {
		const tb = sc(.5), ct = [0, cy];
		for (let k = 0; k < n; k++) { const a = p[k], b2 = p[(k + 1) % n], ta = tb[k], tbb = tb[(k + 1) % n], ang = Math.atan2((a[1] + b2[1]) / 2 - cy, (a[0] + b2[0]) / 2); tri(a, b2, tbb, sh(ang, k)); tri(a, tbb, ta, sh(ang + .7, k + 5, -4)); }
		for (let k = 0; k < n; k++) { const a = tb[k], b2 = tb[(k + 1) % n], ang = Math.atan2((a[1] + b2[1]) / 2 - cy, (a[0] + b2[0]) / 2); tri(a, b2, ct, sh(ang * 2 + PI, k + 2, k % 2 ? 16 : 4)); }
	}
	Poly(c, p); c.strokeStyle = HSL(hu, sat ? 60 : 0, 88, .9); c.lineWidth = 1.5; c.stroke();
	[0, Math.floor(n / 3), Math.floor(n * 2 / 3)].forEach((k, j) => { const tw = Math.max(0, Math.sin(t * 2.6 + j * 2.1 + seed)), q = p[k]; Star(c, q[0], q[1], R0 * .28 * tw, tw); });
}
// Boule à facettes : contour de la forme (le bas en 0)
function DiscoShape(c, cut, w, h) {
	c.beginPath();
	if (cut === 'rond') c.ellipse(0, -h / 2, w, h / 2, 0, 0, TAU);
	if (cut === 'coeur') for (let k = 0; k <= 40; k++) { const t = k / 40 * TAU, px = w * Math.pow(Math.sin(t), 3), py = -h * HeartY(t); k ? c.lineTo(px, py) : c.moveTo(px, py); }
	if (cut === 'etoile') for (let k = 0; k < 10; k++) { const a = -PI / 2 + k * PI / 5, r = k % 2 ? .5 : 1.08, px = Math.cos(a) * w * r, py = -h * .53 + Math.sin(a) * h * .55 * r; k ? c.lineTo(px, py) : c.moveTo(px, py); }
	if (cut === 'cube') { const r = w * .25; c.moveTo(-w + r, -h); c.arcTo(w, -h, w, 0, r); c.arcTo(w, 0, -w, 0, r); c.arcTo(-w, 0, -w, -h, r); c.arcTo(-w, -h, w, -h, r); }
	c.closePath();
}
function DrawDisco(c, cut, w, h, R0, hu, sat, t, i) {
	const cy = -h / 2, hh = h / 2 * 1.05, rot = t * .9 + i;
	DiscoShape(c, cut, w, h); c.fillStyle = '#15151E'; c.fill(); c.save(); DiscoShape(c, cut, w, h); c.clip();
	if (cut === 'cube') {
		const s = R0 * .3;
		for (let r = 0; r * s < h + s; r++) for (let q = 0; q * s < w * 2 + s; q++) {
			const tx = -w + q * s, ty = -h + r * s, id = r * 31 + q, wave = Math.sin(t * 4 - (q + r) * .7 + i), lit = (-(tx + s / 2) / w * .5 - (ty + s / 2 - cy) / hh * .6);
			let l = 26 + 22 * Rnd(id) + 24 * Math.max(0, lit); if (wave > .93 || Math.sin(t * 3 + id * 1.7) > .985) l = 94;
			c.fillStyle = HSL(hu, sat, l); c.fillRect(tx + 1, ty + 1, s - 2, s - 2);
		}
	} else {
		const rows = 10, cl = 18, dl = PI / rows, dn = TAU / cl, Pp = (lo, la) => [Math.sin(lo) * Math.cos(la) * w * 1.08, cy + Math.sin(la) * hh];
		for (let j = 0; j < rows; j++) {
			const la0 = -PI / 2 + j * dl, la1 = la0 + dl;
			for (let k = 0; k < cl; k++) {
				const lo0 = k * dn + rot, lo1 = lo0 + dn, lm = (lo0 + lo1) / 2, am = (la0 + la1) / 2, f = Math.cos(lm) * Math.cos(am);
				if (f <= 0) continue;
				const q = [Pp(lo0, la0), Pp(lo1, la0), Pp(lo1, la1), Pp(lo0, la1)], mx = (q[0][0] + q[2][0]) / 2, my = (q[0][1] + q[2][1]) / 2, id = j * cl + k, lit = -Math.sin(lm) * .5 - Math.sin(am) * .7;
				let l = 18 + 30 * f * f * (.55 + .45 * Rnd(id)) + 30 * Math.max(0, lit) ** 2; if (Math.sin(t * 3.2 + id * 1.71) > .975) l = 95;
				c.beginPath(); q.forEach((pp, n) => { const px = mx + (pp[0] - mx) * .84, py = my + (pp[1] - my) * .84; n ? c.lineTo(px, py) : c.moveTo(px, py); }); c.closePath();
				c.fillStyle = HSL(hu, sat, Math.min(96, l)); c.fill();
			}
		}
	}
	c.restore(); DiscoShape(c, cut, w, h); c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 1.4; c.stroke();
	[[-.75, -.85], [.7, -.3], [.15, -1.02]].forEach(([a, bb], j) => { const tw = Math.max(0, Math.sin(t * 2.8 + j * 2.3 + i)); Star(c, a * w, bb * h, R0 * .3 * tw, tw); });
}
const BONE = '#EDE6D6', BONE_D = '#8F8676', INK = '#15111E';
// Drapeau transgenre (effet « Fierté trans »)
const TRANS = ['#5BCEFA', '#F5A9B8', '#FFFFFF', '#F5A9B8', '#5BCEFA'];
function PrideFlag(b) { return b.pride > 0; }
function Bone(c, px, py, len, ang, th) { c.save(); c.translate(px, py); c.rotate(ang); c.fillStyle = BONE; c.strokeStyle = BONE_D; c.lineWidth = 1; c.beginPath(); c.rect(-len / 2, -th / 2, len, th); c.fill(); [-1, 1].forEach(d => [-1, 1].forEach(e => { c.beginPath(); c.arc(d * len / 2, e * th * .55, th * .62, 0, TAU); c.fill(); })); c.restore(); }

// Tenues du style Saisonnier
function SeasonOutfit(c, b, M) {
	const top = M.top, w = M.ax, r = M.R, gr = b.to > 0;
	if (CFG.season === 'hiver') {
		c.fillStyle = gr ? HSL(0, 0, 45) : '#D63B47'; c.beginPath(); c.moveTo(-w * .66, top * .78); c.quadraticCurveTo(-w * .1, top * 1.5, w * .78, top * 1.2); c.quadraticCurveTo(w * .3, top * 1, w * .66, top * .78); c.quadraticCurveTo(0, top * .95, -w * .66, top * .78); c.fill();
		c.fillStyle = '#F4F4F8'; c.beginPath(); c.ellipse(0, top * .8, w * .7, r * .14, 0, 0, TAU); c.fill(); c.beginPath(); c.arc(w * .8, top * 1.2, r * .15, 0, TAU); c.fill();
		c.fillStyle = gr ? HSL(0, 0, 60) : '#E8A33A'; c.beginPath(); c.ellipse(0, M.ay * .35, w * .85, r * .13, 0, 0, TAU); c.fill(); c.fillRect(w * .35, M.ay * .35, r * .2, r * .45);
	} else if (CFG.season === 'halloween') {
		c.fillStyle = gr ? HSL(0, 0, 25) : '#2B1D3A'; c.beginPath(); c.ellipse(0, top * .85, w * .9, r * .16, 0, 0, TAU); c.fill();
		c.beginPath(); c.moveTo(-w * .5, top * .85); c.quadraticCurveTo(-w * .2, top * 1.6, w * .55, top * 1.75); c.quadraticCurveTo(w * .15, top * 1.4, w * .5, top * .85); c.closePath(); c.fill();
		c.fillStyle = gr ? HSL(0, 0, 55) : '#F28C28'; c.fillRect(-w * .45, top * .95, w * .9, r * .12);
	} else if (CFG.season === 'printemps') {
		for (let k = 0; k < 7; k++) { const a = PI + k / 6 * PI, px = Math.cos(a) * w * .7, py = top * .75 + Math.sin(a) * r * .25; c.fillStyle = gr ? HSL(0, 0, 80) : HSL(330 + k * 25, 80, 78); for (let q = 0; q < 5; q++) { const aa = q / 5 * TAU; c.beginPath(); c.arc(px + Math.cos(aa) * r * .09, py + Math.sin(aa) * r * .09, r * .08, 0, TAU); c.fill(); } c.fillStyle = gr ? HSL(0, 0, 60) : '#F5C542'; c.beginPath(); c.arc(px, py, r * .06, 0, TAU); c.fill(); }
	} else if (CFG.season === 'ete') {
		const ry = M.bot * .25;
		c.lineWidth = r * .28; c.strokeStyle = gr ? HSL(0, 0, 70) : '#FF6B6B'; c.beginPath(); c.ellipse(0, ry, w * 1.08, r * .3, 0, 0, TAU); c.stroke();
		c.strokeStyle = '#FFFFFF'; c.setLineDash([r * .35, r * .35]); c.beginPath(); c.ellipse(0, ry, w * 1.08, r * .3, 0, 0, TAU); c.stroke(); c.setLineDash([]);
		if (b.role !== 'vip' || !V.vipShades) Shades(c, M);
	}
}
function Shades(c, M) {
	const ey = M.fy, sp = M.sep, R0 = M.R;
	c.fillStyle = '#15151c'; [-1, 1].forEach(d => { c.beginPath(); c.ellipse(d * sp, ey, R0 * .22, R0 * .16, 0, 0, TAU); c.fill(); });
	c.fillRect(-sp * .6, ey - R0 * .08, sp * 1.2, R0 * .06);
	c.fillStyle = 'rgba(255,255,255,.7)'; [-1, 1].forEach(d => c.fillRect(d * sp - R0 * .12, ey - R0 * .08, R0 * .08, R0 * .04));
}

// Dessin du corps par style (coordonnées centrées sur le corps)
const STYLES = {
	standard: (c, b, M, t) => StdBody(c, b, M, t),
	saison: (c, b, M, t) => { StdBody(c, b, M, t); M.post = () => SeasonOutfit(c, b, M); },
	photo: (c, b, M, t) => {
		const K = Colors(b);
		c.save(); BodyPath(c, b, M); c.clip();
		if (ImageReady(b.img)) {
			const size = Math.max(M.ax * 2, M.bot - M.top) * 1.05, iw = b.img.naturalWidth, ih = b.img.naturalHeight, sc = size / Math.min(iw, ih);
			if (K.gr) c.filter = 'grayscale(1)';
			c.drawImage(b.img, -iw * sc / 2, (M.top + M.bot) / 2 - ih * sc / 2, iw * sc, ih * sc);
			c.filter = 'none';
		} else {
			c.fillStyle = K.gr ? HSL(0, 0, 45) : HSL(b.hh + 180, 45, 38); c.fillRect(-M.ax * 2, M.top * 2, M.ax * 4, M.bot * 2 - M.top * 2);
			c.fillStyle = 'rgba(255,255,255,.9)'; c.font = `600 ${Math.round(M.R * 1.1)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
			c.fillText((b.name[0] || '?').toUpperCase(), 0, (M.top + M.bot) / 2 + M.R * .1);
		}
		c.restore();
		BodyPath(c, b, M); c.fillStyle = 'rgba(255,255,255,.1)'; c.fill(); c.strokeStyle = K.A; c.lineWidth = 4; c.stroke(); Shine(c, M, .45);
		M.face = V.photoFace ? 'sclera' : 'none';
	},
	neon: (c, b, M, t) => {
		const K = Colors(b);
		BodyPath(c, b, M); c.fillStyle = 'rgba(25,12,45,.9)'; c.fill();
		[[8, .18], [4, .4], [1.8, 1]].forEach(([lw, a]) => { BodyPath(c, b, M); c.strokeStyle = K.gr ? HSL(0, 0, 70, a) : b.exact ? HSL(b.hh, b.ss, b.ll, a) : HSL(b.hh, 95, a === 1 ? 75 : 65, a); c.lineWidth = lw; c.stroke(); });
		M.face = 'neon'; M.ink = K.gr ? HSL(0, 0, 80) : b.exact ? K.B2 : HSL(b.hh + 150, 95, 72);
	},
	bonbon: (c, b, M, t) => {
		const K = Colors(b);
		BodyPath(c, b, M); c.fillStyle = K.gr ? HSL(0, 0, 60, .9) : b.exact ? HSL(b.hh, b.ss, b.ll, .92) : HSL(b.hh, 95, 58, .88); c.fill();
		c.save(); BodyPath(c, b, M); c.clip(); c.fillStyle = K.gr ? HSL(0, 0, 72, .8) : b.exact ? HSL(b.hh, b.ss, Math.min(96, b.ll + 8), .8) : HSL(b.hh + 15, 100, 72, .8); c.beginPath(); c.ellipse(0, M.top * .35, M.ax * .6, M.ay * .45, 0, 0, TAU); c.fill();
		c.fillStyle = 'rgba(255,255,255,.8)'; for (let k = 0; k < 9; k++) c.fillRect(Math.sin(k * 7.3) * M.ax * .7, M.top * (.15 + ((k * .37) % 1) * .7), 2, 2); c.restore();
		BodyPath(c, b, M); Stroke(c, K.gr ? HSL(0, 0, 40) : b.exact ? K.B2 : HSL(b.hh, 90, 40), 2); Shine(c, M, .85);
		if (V.shine) { c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.arc(-M.ax * .2, M.top * .85, M.R * .07, 0, TAU); c.fill(); }
	},
	crayon: (c, b, M, t) => {
		const K = Colors(b), f = Math.floor(t * 8), j = k => Math.sin(f * 12.9 + k * 78.2 + b.seed) * 1.6;
		c.save(); c.translate(2.5, 2); BodyPath(c, b, M); c.fillStyle = K.gr ? HSL(0, 0, 72) : HSL(b.hh, 55, 72); c.fill(); c.restore();
		c.save(); BodyPath(c, b, M); c.clip(); c.strokeStyle = K.gr ? HSL(0, 0, 50, .5) : HSL(b.hh, 45, 55, .5); c.lineWidth = 1.2;
		for (let k = -8; k < 8; k++) { c.beginPath(); c.moveTo(k * M.R * .22, M.bot); c.lineTo(k * M.R * .22 + M.R, M.top * 1.1); c.stroke(); }
		c.restore(); c.strokeStyle = '#2A2A35'; c.lineWidth = 1.6;
		for (let k = 0; k < 2; k++) { c.save(); c.translate(j(k), j(k + 3)); BodyPath(c, b, M); c.stroke(); c.restore(); }
		M.ink = '#2A2A35';
	},
	aquarelle: (c, b, M, t) => {
		const K = Colors(b), hu = b.hh, sa = K.gr ? 0 : b.exact ? b.ss : 45;
		if (!b.aqv) {
			(b.exact ? [[1, 0, 0, b.ll + 4, .55], [.84, M.ax * .07, M.ay * .05, b.ll - 4, .6], [.66, M.ax * .13, M.ay * .1, b.ll - 12, .65]] : [[1, 0, 0, 76, .42], [.84, M.ax * .07, M.ay * .05, 64, .5], [.66, M.ax * .13, M.ay * .1, 48, .6]]).forEach(([sc, dx, dy, l, a], k) => {
				BodyPath(c, b, M, { sc, dx, dy, nz: k * 2.3 + b.seed, t }); c.fillStyle = HSL(hu, sa, l, a); c.fill(); c.strokeStyle = HSL(hu, sa + 5, l - 14, a * .8); c.lineWidth = 1.3; c.stroke();
			});
		} else {
			const o = { nz: 4.2 + b.seed, t };
			BodyPath(c, b, M, o); c.fillStyle = HSL(hu, sa, 90, .6); c.fill();
			c.save(); BodyPath(c, b, M, o); c.clip();
			c.beginPath(); c.moveTo(-M.ax * 2, M.bot);
			for (let k = 0; k <= 20; k++) { const xx = -M.ax * 1.2 + k * M.ax * 2.4 / 20; c.lineTo(xx, M.ay * .05 + Math.sin(k * 1.9 + t * .4) * M.ay * .1 + Math.sin(k * 4.3) * M.ay * .06); }
			c.lineTo(M.ax * 2, M.bot * 3); c.lineTo(-M.ax * 2, M.bot * 3); c.closePath(); c.fillStyle = b.exact ? K.B2 : HSL(hu, sa + 10, 68, .6); c.fill();
			c.fillStyle = HSL(hu + 50, sa + 10, 65, .3); c.beginPath(); c.arc(M.ax * .45, M.top * .2, M.ax * .5, 0, TAU); c.fill();
			c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(-M.ax * .1, M.top * .35, M.ax * .4, 0, TAU); c.fill();
			c.restore(); BodyPath(c, b, M, o); c.strokeStyle = HSL(hu, sa + 5, 58, .5); c.lineWidth = 1.6; c.stroke();
		}
		M.ink = `hsla(${hu},30%,22%,.85)`;
	},
	pierre: (c, b, M, t) => {
		const K = Colors(b), w = M.ax * .95, h = M.bot - M.top;
		c.save(); c.translate(0, M.bot); DrawGem(c, b.cut, b.cut === 'coeur' ? w * 1.05 : w, b.cut === 'emeraude' ? h * .88 : h, M.R, b.hh, K.gr ? 0 : b.exact ? b.ss : 72, t, b.seed); c.restore();
		M.fy = M.bot + GemCenter(b.cut, h) + (b.cut === 'poire' ? h * .08 : 0); M.sep = w * .3; M.ink = '#0E1B33';
	},
	disco: (c, b, M, t) => {
		const K = Colors(b), w = M.ax * (b.dcut === 'coeur' ? 1.08 : 1), h = M.bot - M.top;
		c.save(); c.translate(0, M.bot); DrawDisco(c, b.dcut, w, h, M.R, b.hh, K.gr ? 0 : b.exact ? Math.min(b.ss, 45) : 28, t, b.seed); c.restore();
		M.fy = M.bot - h * (b.dcut === 'coeur' ? .58 : .5); M.sep = w * .32; M.face = 'sclera';
	},
	squelette: (c, b, M, t) => {
		const K = Colors(b);
		if (b.skv === 'radio') {
			const hu = K.gr ? 0 : b.hh, sa = K.gr ? 0 : 55, h = M.bot - M.top, r = M.R, hy = M.top + h * .3;
			BodyPath(c, b, M); c.fillStyle = HSL(hu, sa, 22, .78); c.fill();
			c.save(); BodyPath(c, b, M); c.clip();
			const sy = M.top + h * (.5 + .5 * Math.sin(t * 1.4)); c.fillStyle = HSL(hu, 80, 60, .18); c.fillRect(-M.ax * 2, sy - r * .15, M.ax * 4, r * .3);
			c.strokeStyle = 'rgba(235,245,240,.85)'; c.fillStyle = 'rgba(235,245,240,.85)'; c.lineWidth = 2; c.lineCap = 'round';
			c.beginPath(); c.arc(0, hy, r * .34, 0, TAU); c.fill();
			for (let k = 0; k < 5; k++) { c.beginPath(); c.arc(0, hy + r * .45 + k * r * .2, r * .06, 0, TAU); c.fill(); }
			for (let k = 0; k < 3; k++) { c.beginPath(); c.ellipse(0, hy + r * .55 + k * r * .2, r * (.5 - k * .06), r * .1, 0, PI * .05, PI * .95); c.stroke(); }
			c.beginPath(); c.ellipse(0, hy + r * 1.5, r * .32, r * .12, 0, 0, PI); c.stroke();
			const sw = Math.sin(t * 3 + b.seed) * .35; [-1, 1].forEach(d => { c.beginPath(); c.moveTo(d * r * .45, hy + r * .55); c.lineTo(d * r * .85, hy + r * .95 + d * sw * r * .2); c.stroke(); });
			c.restore(); BodyPath(c, b, M); c.strokeStyle = HSL(hu, 80, 62); c.lineWidth = 1.8; c.stroke();
			M.face = 'radio'; M.fy = hy; M.sep = r * .13; return;
		}
		BodyPath(c, b, M); c.fillStyle = BONE; c.fill();
		c.save(); BodyPath(c, b, M); c.clip(); c.fillStyle = 'rgba(120,105,85,.18)'; c.beginPath(); c.ellipse(M.ax * .3, M.bot * .3, M.ax * .8, M.ay * .7, 0, 0, TAU); c.fill(); c.restore();
		BodyPath(c, b, M); c.strokeStyle = BONE_D; c.lineWidth = 2; c.stroke();
		if (b.skv === 'crane') { c.strokeStyle = BONE_D; c.lineWidth = 1.2; c.beginPath(); c.moveTo(M.ax * .15, M.top); c.lineTo(M.ax * .25, M.top * .85); c.lineTo(M.ax * .15, M.top * .75); c.lineTo(M.ax * .28, M.top * .62); c.stroke(); }
		else { c.fillStyle = HSL(b.hh + 60, K.gr ? 0 : 80, 60); [-.3, 0, .3].forEach(k => { c.beginPath(); c.arc(k * M.ax, M.top * .82 + Math.abs(k) * M.ay * .2, M.R * .06, 0, TAU); c.fill(); }); }
		M.face = 'skull'; M.fy = M.top * .25;
	},
	astro: (c, b, M, t) => {
		const K = Colors(b);
		BodyPath(c, b, M); c.fillStyle = K.A; c.fill();
		c.save(); BodyPath(c, b, M); c.clip(); c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(-M.ax * 2, M.ay * .35, M.ax * 4, M.R * .16); c.fillStyle = K.B2; c.beginPath(); c.arc(M.ax * .35, M.ay * .62, M.R * .11, 0, TAU); c.fill(); c.restore();
		BodyPath(c, b, M); Stroke(c, K.D, 2.5);
		M.post = () => {
			const rad = Math.max(M.ax * 1.02, (M.bot - M.top) * .42), dc = M.fy - M.R * .05;
			c.fillStyle = 'rgba(190,225,255,.16)'; c.beginPath(); c.arc(0, dc, rad, 0, TAU); c.fill(); c.strokeStyle = 'rgba(220,240,255,.8)'; c.lineWidth = 2; c.stroke();
			c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 2.5; c.beginPath(); c.arc(0, dc, rad * .8, PI * 1.12, PI * 1.45); c.stroke();
			c.fillStyle = '#B8C0CC'; c.beginPath(); c.ellipse(0, dc + rad * .92, rad * .75, M.R * .14, 0, 0, TAU); c.fill();
			c.strokeStyle = '#B8C0CC'; c.lineWidth = 2; c.beginPath(); c.moveTo(rad * .3, dc - rad * .95); c.lineTo(rad * .42, dc - rad * 1.3); c.stroke();
			const on = Math.sin(t * 4 + b.seed) > 0; c.fillStyle = on ? '#FF5A5A' : '#7A2A2A'; c.beginPath(); c.arc(rad * .42, dc - rad * 1.32, M.R * .08, 0, TAU); c.fill();
			if (on) { c.fillStyle = 'rgba(255,90,90,.25)'; c.beginPath(); c.arc(rad * .42, dc - rad * 1.32, M.R * .18, 0, TAU); c.fill(); }
		};
	}
};

// Visage
const SPR = { eye: ['wx', 'xx', 'xx'], blink: ['xxx'], cross: ['x.x', '.x.', 'x.x'], happy: ['.x.', 'x.x'], smile: ['x...x', '.xxx.'], o: ['.x.', 'x.x', '.x.'], flat: ['xxxx'], cheek: ['pp'], shades: ['xxxxx.xxxxx', 'xwxxxxxwxxx', '.xxx...xxx.'] };
function Sprite(c, g, cx, cy, P) {
	const gh = g.length, gw = g[0].length, ox2 = Math.round(cx - gw * P / 2), oy = Math.round(cy - gh * P / 2);
	for (let r = 0; r < gh; r++) for (let q = 0; q < gw; q++) { const ch = g[r][q]; if (ch === '.') continue; c.fillStyle = ch === 'x' ? '#16220F' : ch === 'w' ? '#FFFFFF' : 'rgba(255,120,150,.8)'; c.fillRect(ox2 + q * P, oy + r * P, P, P); }
}
function Expression(b) { return { closed: b.blink < .12 || b.state === 'dodo' || b.melt > .6, happy: b.hug || b.state === 'danse', cross: b.to > 0, wide: b.state === 'regarde', talk: b.talk > 0, air: b.y < -4 || b.state === 'tourne' || (b.cata && b.launched), sleep: b.state === 'dodo' }; }
function Face(c, b, M, t) {
	const E = Expression(b), lo = b.look * M.R * .12, R0 = M.R, fy = M.fy, sep = M.sep, ink = b.to ? '#3A3A3A' : M.ink;
	if (M.face === 'none') return;
	if (M.face === 'pix') {
		const P = 3, s2 = Math.round(sep / P) * P;
		[-1, 1].forEach(d => { Sprite(c, E.cross ? SPR.cross : E.happy ? SPR.happy : E.closed ? SPR.blink : SPR.eye, lo + d * s2, fy, P); Sprite(c, SPR.cheek, lo + d * (s2 + P * 2), fy + P * 4, P); });
		Sprite(c, E.cross ? SPR.flat : (E.air || (E.talk && Math.sin(t * 14) > 0)) ? SPR.o : SPR.smile, lo, fy + P * 4, P); return;
	}
	if (M.face === 'skull') {
		const deco = b.skv === 'fleuri', hu = b.to ? 0 : b.hh;
		[-1, 1].forEach(d => {
			const ex = d * sep;
			if (deco && !b.to) { c.fillStyle = HSL(hu + d * 30, 80, 62); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + t * .2; c.beginPath(); c.arc(ex + Math.cos(a) * R0 * .24, fy + Math.sin(a) * R0 * .27, R0 * .08, 0, TAU); c.fill(); } }
			c.fillStyle = INK; c.beginPath(); c.ellipse(ex, fy, R0 * .17, R0 * .21, d * .15, 0, TAU); c.fill();
			if (E.cross) { c.strokeStyle = '#888'; c.lineWidth = 2; c.beginPath(); c.moveTo(ex - R0 * .08, fy - R0 * .08); c.lineTo(ex + R0 * .08, fy + R0 * .08); c.moveTo(ex + R0 * .08, fy - R0 * .08); c.lineTo(ex - R0 * .08, fy + R0 * .08); c.stroke(); }
			else if (!E.closed) { c.fillStyle = HSL(hu, 95, 65); c.beginPath(); c.arc(ex + lo * .5, fy + R0 * .03, R0 * .05, 0, TAU); c.fill(); c.fillStyle = HSL(hu, 95, 65, .25); c.beginPath(); c.arc(ex + lo * .5, fy + R0 * .03, R0 * .11, 0, TAU); c.fill(); }
		});
		c.fillStyle = deco ? HSL(hu, 80, 55) : INK; c.beginPath(); c.moveTo(0, fy + R0 * .16); c.lineTo(-R0 * .07, fy + R0 * .3); c.lineTo(R0 * .07, fy + R0 * .3); c.closePath(); c.fill();
		const my = fy + R0 * .52, tw = R0 * .13, n = 5, jaw = (E.talk ? Math.max(0, Math.sin(t * 16)) * R0 * .14 : 0) + (E.air ? R0 * .08 : 0);
		if (deco) { c.strokeStyle = INK; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-tw * n / 2, my); c.lineTo(tw * n / 2, my); for (let k = 0; k <= n; k++) { const tx = -tw * n / 2 + k * tw; c.moveTo(tx, my - R0 * .07); c.lineTo(tx, my + R0 * .07); } c.stroke(); return; }
		c.fillStyle = INK; c.fillRect(-tw * n / 2 - 1, my - R0 * .1, tw * n + 2, R0 * .2 + jaw);
		c.fillStyle = BONE; c.strokeStyle = BONE_D; c.lineWidth = .8;
		for (let k = 0; k < n; k++) { const tx = -tw * n / 2 + k * tw; c.fillRect(tx + .6, my - R0 * .1, tw - 1.2, R0 * .1); c.strokeRect(tx + .6, my - R0 * .1, tw - 1.2, R0 * .1); c.fillRect(tx + .6, my + jaw, tw - 1.2, R0 * .1); c.strokeRect(tx + .6, my + jaw, tw - 1.2, R0 * .1); }
		return;
	}
	if (M.face === 'radio') {
		const hu = b.to ? 0 : b.hh; c.fillStyle = HSL(hu, 55, 18);
		[-1, 1].forEach(d => { c.beginPath(); c.ellipse(d * sep, fy, R0 * .08, R0 * .1, 0, 0, TAU); c.fill(); });
		if (!E.closed && !E.cross) { c.fillStyle = HSL(hu, 95, 65); [-1, 1].forEach(d => { c.beginPath(); c.arc(d * sep + lo * .3, fy + R0 * .02, R0 * .03, 0, TAU); c.fill(); }); }
		return;
	}
	c.lineCap = 'round'; c.lineWidth = 2.2;
	[-1, 1].forEach(d => {
		const px = d * sep + lo;
		if (M.face === 'sclera') { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(px, fy, R0 * .15, R0 * .19, 0, 0, TAU); c.fill(); }
		c.fillStyle = ink; c.strokeStyle = ink;
		if (E.cross) { c.beginPath(); c.moveTo(px - R0 * .09, fy - R0 * .09); c.lineTo(px + R0 * .09, fy + R0 * .09); c.moveTo(px + R0 * .09, fy - R0 * .09); c.lineTo(px - R0 * .09, fy + R0 * .09); c.stroke(); }
		else if (E.happy) { c.beginPath(); c.arc(px, fy + 2, R0 * .11, PI + .3, -.3); c.stroke(); }
		else if (E.closed) { c.beginPath(); c.moveTo(px - R0 * .1, fy); c.lineTo(px + R0 * .1, fy); c.stroke(); }
		else if (M.face === 'neon') { c.beginPath(); c.arc(px, fy, R0 * .1, 0, TAU); c.stroke(); }
		else {
			const big = (E.wide ? 1.2 : 1) * (b.big ? 1.2 : 1);
			c.beginPath(); c.ellipse(px, fy, R0 * .1 * big, R0 * .15 * big, 0, 0, TAU); c.fill();
			c.fillStyle = '#fff'; c.beginPath(); c.arc(px - R0 * .035 + b.look * R0 * .03, fy - R0 * .06 * big, R0 * .045 * big, 0, TAU); c.fill();
			if (b.big) { c.beginPath(); c.arc(px + R0 * .04, fy + R0 * .06, R0 * .025, 0, TAU); c.fill(); }
		}
	});
	if (M.face === 'std' && !b.to) { c.fillStyle = HSL(b.hh, b.ss + 10, b.ll + 14, .5); [-1, 1].forEach(d => { c.beginPath(); c.ellipse(d * sep * 1.3 + lo, fy + R0 * .2, R0 * .12, R0 * .06, 0, 0, TAU); c.fill(); }); }
	const my = fy + R0 * .27, talk = E.talk ? Math.abs(Math.sin(t * 14)) : 0;
	c.strokeStyle = ink; c.fillStyle = M.face === 'neon' ? 'rgba(0,0,0,0)' : '#5A2A3A'; c.lineWidth = 2;
	if (E.cross) { c.beginPath(); c.moveTo(lo - R0 * .1, my); c.lineTo(lo + R0 * .1, my); c.stroke(); }
	else if (E.air || talk > .2) { c.beginPath(); c.ellipse(lo, my + 2, R0 * .1, R0 * .1 * (talk || 1), 0, 0, TAU); M.face === 'neon' ? c.stroke() : c.fill(); }
	else if (E.sleep) { c.beginPath(); c.arc(lo, my + 2, R0 * .05, 0, TAU); c.stroke(); }
	else { c.beginPath(); c.arc(lo, my - R0 * .03, R0 * .11, .25, PI - .25); c.stroke(); }
}
// Accessoires de rôle
function Crown(c, ty, R0, small) {
	const k = small ? .7 : 1;
	c.fillStyle = '#F5C542'; c.strokeStyle = '#A9791A'; c.lineWidth = 1.5;
	c.beginPath(); c.moveTo(-R0 * .4 * k, ty); c.lineTo(-R0 * .45 * k, ty - R0 * .4 * k); c.lineTo(-R0 * .2 * k, ty - R0 * .2 * k); c.lineTo(0, ty - R0 * .5 * k); c.lineTo(R0 * .2 * k, ty - R0 * .2 * k); c.lineTo(R0 * .45 * k, ty - R0 * .4 * k); c.lineTo(R0 * .4 * k, ty); c.closePath(); c.fill(); c.stroke();
	c.fillStyle = '#E24B6A'; c.beginPath(); c.arc(0, ty - R0 * .12 * k, R0 * .07 * k, 0, TAU); c.fill();
}
function Accessories(c, b, M, t) {
	const R0 = M.R, ears = ['standard', 'saison', 'pixel'].includes(b.style) ? b.ear : 'aucune', ty = M.top - (ears === 'lapin' ? R0 * 1.3 : ears === 'aucune' ? 2 : R0 * .5) - (b.style === 'saison' ? R0 * .35 : 0);
	if (b.role === 'vip' && V.vipShades) { if (b.style === 'pixel') Sprite(c, SPR.shades, b.look * R0 * .12, M.fy, 3); else Shades(c, M); }
	if (b.role === 'mod' && V.modSword) {
		c.save(); c.translate(M.ax * 1.05, M.fy + R0 * .35); c.rotate(-.5 + Math.sin(t * 3 + b.seed) * .08);
		c.fillStyle = '#D9DEE8'; c.strokeStyle = '#5A6070'; c.lineWidth = 1.5;
		c.beginPath(); c.moveTo(-R0 * .07, 0); c.lineTo(-R0 * .07, -R0 * 1.05); c.lineTo(0, -R0 * 1.25); c.lineTo(R0 * .07, -R0 * 1.05); c.lineTo(R0 * .07, 0); c.closePath(); c.fill(); c.stroke();
		c.fillStyle = '#E0B040'; c.fillRect(-R0 * .28, 0, R0 * .56, R0 * .1); c.fillStyle = '#7A4A2A'; c.fillRect(-R0 * .06, R0 * .1, R0 * .12, R0 * .32);
		c.restore();
	}
	if (b.role === 'streamer' && V.streamerMark === 'couronne') Crown(c, ty, R0, false);
	if (b.role === 'streamer' && V.streamerMark === 'etoile') { c.fillStyle = '#F5C542'; c.beginPath(); for (let k = 0; k < 10; k++) { const a = -PI / 2 + k * PI / 5, r = (k % 2 ? .2 : .45) * R0; c.lineTo(Math.cos(a) * r, ty - R0 * .3 + Math.sin(a) * r); } c.closePath(); c.fill(); }
	if (b.role === 'sub' && V.subMark === 'couronne') Crown(c, ty, R0, true);
	if (PrideFlag(b)) Flag(c, b, M, t);
}
// Drapeau transgenre brandi : levé au-dessus de la tête et agité de gauche à droite
function Flag(c, b, M, t) {
	const R0 = M.R, len = (M.bot - M.top) * .9 + R0 * 1.4, fw = R0 * 1.15, fh = R0 * .72, cols = 8;
	const swing = -.18 + Math.sin(t * 4.2 + b.seed) * .32;   // le bras qui agite le drapeau
	c.save();
	c.translate(-M.ax * .85, M.fy + R0 * .35); c.rotate(swing);
	c.strokeStyle = '#8A6A4A'; c.lineWidth = 2.2; c.lineCap = 'round';
	c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -len); c.stroke();
	c.fillStyle = '#F5C542'; c.beginPath(); c.arc(0, -len - 1.5, 2.2, 0, TAU); c.fill();
	const y0 = -len + 1;
	for (let q = 0; q < cols; q++) {
		const x0 = -q * fw / cols, x1 = -(q + 1) * fw / cols;
		const w0 = Math.sin(t * 7 - q * .9 + b.seed) * R0 * .09 * q / cols, w1 = Math.sin(t * 7 - (q + 1) * .9 + b.seed) * R0 * .09 * (q + 1) / cols;
		TRANS.forEach((col, k) => {
			c.fillStyle = col; c.beginPath();
			c.moveTo(x0, y0 + fh * k / 5 + w0); c.lineTo(x1, y0 + fh * k / 5 + w1); c.lineTo(x1, y0 + fh * (k + 1) / 5 + w1 + .4); c.lineTo(x0, y0 + fh * (k + 1) / 5 + w0 + .4); c.closePath(); c.fill();
		});
	}
	c.restore();
}
function RoundRect(c, a, b2, w, h, r) { c.beginPath(); c.moveTo(a + r, b2); c.arcTo(a + w, b2, a + w, b2 + h, r); c.arcTo(a + w, b2 + h, a, b2 + h, r); c.arcTo(a, b2 + h, a, b2, r); c.arcTo(a, b2, a + w, b2, r); c.closePath(); }

function DrawBlob(b, t) {
	const M = Metrics(b, t), S = b.S, footY = G + b.y * S, sh = b.ban ? (R() - .5) * b.ban * 6 : 0;
	x.save(); x.globalAlpha = b.alpha;
	// Ombre au sol
	x.fillStyle = `rgba(0,0,0,${.3 / (1 - b.y / 300)})`; x.beginPath(); x.ellipse(b.x, G + 2, Math.max(1, M.ax * S * .95 / (1 - b.y / 400)), M.R * S * .18, 0, 0, TAU); x.fill();
	if (b.style === 'pixel') {
		// Corps dessiné en basse résolution puis agrandi sans lissage ; le visage reste net
		const px = V.pixelSize, size = Math.ceil(b.r * 6 * S / px) + 2, k = S / px;
		if (oc.width !== size) { oc.width = size; oc.height = size; }
		ox.setTransform(1, 0, 0, 1, 0, 0); ox.clearRect(0, 0, size, size);
		ox.setTransform(k, 0, 0, k, size / 2, size / 2); ox.rotate(b.rot); StdBody(ox, b, M, t, 4);
		x.imageSmoothingEnabled = false;
		x.drawImage(oc, Math.round(b.x + sh - size * px / 2), Math.round(footY + M.cy * S - size * px / 2), size * px, size * px);
		x.imageSmoothingEnabled = true; M.face = 'pix';
	}
	x.translate(b.x + sh, footY + M.cy * S); x.scale(S, S); x.rotate(b.rot);
	if (b.style !== 'pixel') STYLES[b.style](x, b, M, t);
	Face(x, b, M, t); Accessories(x, b, M, t); if (M.post) M.post();
	x.restore();
	return M;
}
function DrawTexts(b, M) {
	const S = b.S, footY = G + b.y * S, topY = footY + (M.cy + M.top) * S;
	x.save(); x.globalAlpha = b.alpha; x.textAlign = 'center'; x.textBaseline = 'middle';
	const fs = V.nameSize, font = `600 ${fs}px "${V.nameFont}", sans-serif`, Cx = (w) => Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, b.x));
	if (V.showName) {
		x.font = font;
		const icon = V.showPlatformIcon ? PLATFORM_ICONS[b.plat] : null, iw = icon ? fs + 4 : 0, tw = x.measureText(b.name).width, padX = fs * .6, w = tw + iw + padX * 2, hh = fs * 1.5, y0 = G + 8;
		b.labelW = w;
		const cx = Cx(w);
		if (V.nameStyle === 'pill') { x.save(); x.globalAlpha *= V.pillOpacity / 100; x.fillStyle = V.pillColor; RoundRect(x, cx - w / 2, y0, w, hh, hh / 2); x.fill(); x.restore(); }
		if (icon) {
			if (ImageReady(icon)) x.drawImage(icon, cx - w / 2 + padX - 2, y0 + (hh - fs) / 2, fs, fs);
			else { x.fillStyle = PLATFORM_COLORS[b.plat]; x.beginPath(); x.arc(cx - w / 2 + padX + fs / 2 - 2, y0 + hh / 2, fs * .25, 0, TAU); x.fill(); }
		}
		x.fillStyle = b.to ? '#bbb' : V.nameColorMode === 'fixe' ? V.nameColor : HSL(b.hh, b.ss, Math.max(b.ll, 72));
		if (V.nameStyle === 'text') { x.lineWidth = Math.max(2, fs / 5); x.strokeStyle = 'rgba(0,0,0,.65)'; x.strokeText(b.name, cx + iw / 2, y0 + hh / 2 + 1); }
		x.fillText(b.name, cx + iw / 2, y0 + hh / 2 + 1);
	}
	if (V.showTexts && V.showTimeoutTimer && b.to > 0) {
		x.font = font; const txt = '\u29D7 ' + Math.ceil(b.to) + ' s', w = x.measureText(txt).width + fs, hh = fs * 1.5, y0 = topY - hh - 8;
		x.fillStyle = 'rgba(0,0,0,.6)'; RoundRect(x, b.x - w / 2, y0, w, hh, hh / 2); x.fill(); x.fillStyle = '#ddd'; x.fillText(txt, b.x, y0 + hh / 2 + 1);
	}
	if (V.showTexts && V.showBubbles && b.bubble && b.talk > 0 && !b.ban && !b.to) {
		const bs = fs + 1; x.font = `500 ${bs}px "${V.nameFont}", sans-serif`;
		let txt = b.txt; const maxW = Math.max(160, fs * 14);
		while (txt.length > 1 && x.measureText(txt).width > maxW) txt = txt.slice(0, -2) + '…';
		const w = x.measureText(txt).width + bs * 1.3, hh = bs * 1.9, y0 = topY - hh - 14, cx = Cx(w);
		x.globalAlpha = Math.min(1, b.talk * 2) * b.alpha; x.fillStyle = '#fff'; RoundRect(x, cx - w / 2, y0, w, hh, hh / 2); x.fill();
		x.beginPath(); x.moveTo(b.x - 6, y0 + hh - 1); x.lineTo(b.x, y0 + hh + 8); x.lineTo(b.x + 6, y0 + hh - 1); x.fill();
		x.fillStyle = '#2A2030'; x.fillText(txt, cx, y0 + hh / 2 + 1);
	}
	x.restore();
}
function DiscoSpots(b, M, t) {
	if (!V.discoSpots) return;
	const a0 = V.discoIntensity / 100, cy = G + (b.y + M.cy) * b.S;
	for (let k = 0; k < 9; k++) { const a = k / 9 * TAU + t * .6 + b.seed, d = (70 + 20 * Rnd(k + b.h % 50)) * b.S, px = b.x + Math.cos(a) * d, py = cy + Math.sin(a) * d * .5; x.fillStyle = HSL(b.hh + k * 40, 90, 70, .28 * a0); x.beginPath(); x.ellipse(px, py, 5 * b.S, 3.5 * b.S, a, 0, TAU); x.fill(); }
}
// Boule à facettes de la récompense « Soirée disco »
function PartyBall(t) {
	const k = Math.min(1, (partyMax - party) / 1.2, party / 1.2), cx = (XMIN + XMAX) / 2, r = 60 * CFG.scale * .9, by = -r * 2 + k * (r * 2 + H * .22);
	x.save(); x.strokeStyle = 'rgba(220,220,230,.8)'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, 0); x.lineTo(cx, by - r); x.stroke();
	for (let i = 0; i < 26; i++) { const a = i / 26 * TAU + t * .5, d = (W * .18 + Rnd(i) * W * .3), px = cx + Math.cos(a) * d, py = by + Math.abs(Math.sin(a)) * d * .9; x.fillStyle = HSL(i * 47, 90, 70, .22 * k); x.beginPath(); x.ellipse(px, py, 9 * CFG.scale, 6 * CFG.scale, a, 0, TAU); x.fill(); }
	x.translate(cx, by + r); DrawDisco(x, 'rond', r, r * 2, r / 2, 210, 20, t, 0); x.restore();
}
function DrawWeather(t) {
	if (!V.weather || !blobs.some(b => b.style === 'saison' && !b.dead)) return;
	const s = CFG.season; if (s === 'ete') return;
	x.save();
	flakes.forEach((f, i) => {
		const fy = ((f.y + t * f.v) % 1) * G, fx = f.x * W + Math.sin(t + f.y * 9) * 12;
		if (s === 'hiver') { x.fillStyle = 'rgba(255,255,255,.8)'; x.beginPath(); x.arc(fx, fy, f.s * CFG.scale * .8, 0, TAU); x.fill(); }
		else { x.save(); x.translate(fx, fy); x.rotate(f.r + t * (i % 2 ? 1 : -1)); x.fillStyle = s === 'halloween' ? HSL(20 + i * 7 % 30, 85, 50, .85) : HSL(335 + i * 5 % 20, 80, 82, .9); x.beginPath(); x.ellipse(0, 0, f.s * 2.2 * CFG.scale * .6, f.s * CFG.scale * .6, 0, 0, TAU); x.fill(); x.restore(); }
	});
	x.restore();
}
function DrawParticle(p) {
	const a = Math.min(1, p.life / p.max * 2.5);
	x.save(); x.globalAlpha = a;
	if (p.kind === 'txt') { x.fillStyle = p.col; x.font = `${p.size || 16}px sans-serif`; x.textAlign = 'center'; x.fillText(p.txt, p.x, p.y); }
	else if (p.kind === 'conf' || p.kind === 'sq') { x.translate(p.x, p.y); x.rotate(p.rot); x.fillStyle = p.col; x.fillRect(-p.s / 2, -p.s / 2, p.s, p.s); }
	else if (p.kind === 'drop') { x.fillStyle = p.col; x.beginPath(); if (p.vy === 0) x.ellipse(p.x, p.y - 1, p.s * 1.6, p.s * .5, 0, 0, TAU); else x.arc(p.x, p.y, p.s, 0, TAU); x.fill(); }
	else if (p.kind === 'bone') Bone(x, p.x, p.y - 3, p.s, p.rot, p.s * .18);
	else if (p.kind === 'shard') { x.translate(p.x, p.y); x.rotate(p.rot); x.fillStyle = p.col; x.beginPath(); x.moveTo(0, -p.s); x.lineTo(p.s * .7, p.s * .6); x.lineTo(-p.s * .6, p.s * .5); x.closePath(); x.fill(); x.fillStyle = 'rgba(255,255,255,.5)'; x.beginPath(); x.moveTo(0, -p.s); x.lineTo(p.s * .2, p.s * .2); x.lineTo(-p.s * .6, p.s * .5); x.closePath(); x.fill(); }
	else if (p.kind === 'puff') { x.fillStyle = 'rgba(235,235,245,.75)'; x.beginPath(); x.arc(p.x, p.y, p.s * (1.6 - p.life / p.max * .6), 0, TAU); x.fill(); }
	else if (p.kind === 'gem') DrawCheerGem(p);
	x.restore();
}
function DrawCheerGem(p) {
	const [, col, sides, src] = p.tier, s = p.s, img = src ? imageCache.get(src) : null;
	x.translate(p.x, p.y); x.rotate(p.rot);
	if (ImageReady(img)) { x.drawImage(img, -s, -s, s * 2, s * 2); return; }
	const pts = []; for (let k = 0; k < sides; k++) { const a = -PI / 2 + k * TAU / sides, r = sides === 10 ? (k % 2 ? .5 : 1) : 1; pts.push([Math.cos(a) * s * r, Math.sin(a) * s * r]); }
	Poly(x, pts); x.fillStyle = col; x.fill();
	x.fillStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.moveTo(0, 0); pts.slice(0, Math.ceil(sides / 2) + 1).forEach(q => x.lineTo(q[0], q[1])); x.closePath(); x.fill();
	Poly(x, pts); x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 1; x.stroke();
}

////////////////
// ÉVÉNEMENTS //
////////////////

function Confetti(px, py, n, s = 1) { for (let i = 0; i < n; i++) P({ kind: 'conf', x: px, y: py, vx: (R() - .5) * 260 * s, vy: (-120 - R() * 200) * s, col: HSL(R() * 360, 80, 65), life: 1.8, max: 1.8, g: 500 * s, vr: (R() - .5) * 14, s: (3 + R() * 3) * s }); }
// Comptes reconnus comme la chaîne elle-même (pour masquer aussi ses récompenses et ses cheers)
const streamerKeys = new Set();
function Ignored(u) {
	if (u.role === 'streamer') streamerKeys.add(u.key);
	if (!V.showStreamer && (u.role === 'streamer' || streamerKeys.has(u.key))) return true;
	return CFG.ignored.includes(String(u.login || '').toLowerCase()) || CFG.ignored.includes(String(u.name || '').toLowerCase()); }
function PlatformOn(u) { if (u.demo) return true; const p = u.plat; return p === 'twitch' ? V.showTwitch : p === 'youtube' ? V.showYouTube : p === 'kick' ? V.showKick : p === 'tiktok' ? V.showTikTok : true; }
function User(plat, login, name, extra = {}) {
	const l = String(login || name || '').toLowerCase();
	return Object.assign({ plat, login: l, name: name || login || '?', key: `${plat}:${l}` }, extra);
}
// Trouve le blob d'un viewer, ou le crée s'il n'existe pas encore
function Ensure(u, create = true) {
	let b = FindBlob(u);
	if (b) {
		if (u.role && u.role !== 'viewer' && b.role !== u.role) { b.role = u.role; ApplyLook(b); }
		if (u.color && !b.rawColor) { b.rawColor = u.color; ApplyColors(b); }
		if (u.avatar && !b.avatarUrl) b.avatarUrl = u.avatar;
		if (u.uid) b.uid = u.uid;
		return b;
	}
	return create ? MakeBlob(u) : null;
}

// Petits cœurs aux couleurs du drapeau, partout à l'écran, tant que l'effet dure
let heartAcc = 0;
function PrideHearts(dt) {
	if (!V.prideHearts) return;
	const proud = blobs.filter(b => b.pride > 0 && !b.dead);
	if (!proud.length) return;
	heartAcc += dt * (8 + proud.length * 1.2);
	const cols = [TRANS[0], TRANS[1], '#FFFFFF', TRANS[1]];
	while (heartAcc >= 1) {
		heartAcc -= 1;
		const near = R() < .55, b = proud[Math.floor(R() * proud.length)], s = Math.sqrt(CFG.scale);
		P({ txt: '\u2665', col: cols[Math.floor(R() * cols.length)], size: (12 + R() * 14) * s, life: 2.4, max: 2.4,
			x: near ? b.x + (R() - .5) * 50 * b.S : XMIN + R() * (XMAX - XMIN),
			y: near ? ScreenY(b, -b.r * (1.5 + R())) : G - R() * H * .55,
			vx: (R() - .5) * 30, vy: -30 - R() * 50 });
	}
}
// Fierté trans : les blobs brandissent le drapeau pendant la durée choisie
let prideLast = -1e9;
function Pride(list, duration) {
	const d = Math.max(1, Number(duration) || 60);
	list.forEach((b, i) => Schedule(i * .05, () => {
		b.pride = d; Poke(b, 1.5); Jump(b, 300);
		for (let k = 0; k < 4; k++) P({ x: b.x + (R() - .5) * 30 * b.S, y: ScreenY(b, -b.r * 2.4), txt: '\u2665', col: TRANS[k % 2 ? 1 : 0], vx: (R() - .5) * 40, size: 16 * Math.sqrt(b.S) });
	}));
}
function OnChat(u, text, msgId) {
	if (!PlatformOn(u) || Ignored(u)) return;
	const b = Ensure(u);
	if (b.to) return;   // messages ignorés pendant un timeout
	Wake(b);
	if (b.y >= 0 && !b.rising) { b.vy = -160; b.sq = -.2; }
	b.talk = V.bubbleDuration; b.bubble = true; b.txt = String(text || '').replace(/\s+/g, ' ').trim();
	if (msgId) b.msgIds = (b.msgIds || []).concat(String(msgId)).slice(-20);
	const cmd = String(V.prideCommand || '').trim().toLowerCase(), msg = b.txt.toLowerCase();
	if (V.prideCommandEnabled && cmd && (msg === cmd || msg.startsWith(cmd + ' ')) && NOW - prideLast >= V.prideCooldown) {
		prideLast = NOW; Pride(Live(), V.prideDuration);
	}
}
function OnFollow(u) {
	if (!V.reactFollow || !PlatformOn(u) || Ignored(u)) return;
	const b = Ensure(u); Wake(b);
	for (let k = 0; k < 6; k++) Schedule(.3 + k * .15, () => P({ x: b.x + (R() - .5) * 30 * b.S, y: ScreenY(b, -b.r * 2.5), txt: '\u2665', col: '#ff6b8f', size: 18 * Math.sqrt(b.S) }));
}
function OnSub(u) {
	if (!V.reactSub || !PlatformOn(u) || Ignored(u)) return;
	if (!u.role || u.role === 'viewer') u.role = 'sub';
	const b = Ensure(u); Wake(b);
	b.grow = 3; Jump(b, 380); Poke(b, 1.5); Confetti(b.x, ScreenY(b, -b.r * 2), 28, b.S);
	Live().forEach(o => { if (o !== b && !o.to && o.state !== 'calin' && !o.sleepy && !o.cata) { o.state = 'danse'; o.st = 3; } });
}
function OnRaid(u, viewers) {
	if (!V.reactRaid || !PlatformOn(u)) return;
	const b = Ensure(u); Wake(b); b.grow = 3; Confetti(b.x, G - 200, 30, CFG.scale);
	Live().forEach((o, i) => Schedule(i * .05, () => Jump(o, 300)));
}
function OnCheer(u, bits) {
	if (!V.reactCheers || !PlatformOn(u) || Ignored(u)) return;
	bits = Math.max(1, Math.round(bits || 1));
	const b = Ensure(u); Wake(b); Jump(b, 320);
	let tier = TIERS[0]; for (const t of TIERS) if (bits >= t[0]) tier = t;
	const cnt = Math.min(V.cheerMax, 6 + Math.round(bits / 250)), s = 18 * CFG.scale * .5;
	for (let k = 0; k < cnt; k++) {
		const t = bits >= 10000 && R() < .35 ? TIERS[3] : tier, rain = V.cheerMode === 'pluie' || (V.cheerMode === 'mix' && k % 3 === 2), left = k % 2 === 0;
		Schedule(k * .045, () => parts.push(rain
			? { kind: 'gem', tier: t, x: XMIN + R() * (XMAX - XMIN), y: -20, vx: (R() - .5) * 60, vy: 0, g: 900, bounce: .45, vr: (R() - .5) * 6, rot: 0, s: s * (.8 + R() * .5), life: 4.5, max: 4.5 }
			: { kind: 'gem', tier: t, x: left ? XMIN - 12 : XMAX + 12, y: G - 60 - R() * 140 * CFG.scale, vx: (left ? 1 : -1) * (200 + R() * 300) * Math.sqrt(CFG.scale), vy: (-200 - R() * 280) * Math.sqrt(CFG.scale), g: 900 * Math.sqrt(CFG.scale), bounce: .45, vr: (R() - .5) * 10, rot: 0, s: s * (.8 + R() * .5), life: 4.5, max: 4.5 }));
	}
}
function FindTarget(plat, login, uid) {
	const l = String(login || '').toLowerCase();
	return blobs.find(b => !b.dead && !b.ban && b.plat === plat && ((l && b.login === l) || (uid && b.uid && b.uid === String(uid))));
}
function OnBan(plat, login, uid) {
	const b = FindTarget(plat, login, uid); if (!b || b.role === 'streamer') return;
	if (V.banExplode) { b.ban = .001; b.talk = 0; } else Leave(b, 'pop');
}
function OnTimeout(plat, login, uid, seconds) {
	const b = FindTarget(plat, login, uid); if (!b || b.role === 'streamer' || !V.timeoutGray) return;
	b.to = Math.max(1, Number(seconds) || 60); b.talk = 0; b.state = 'to'; b.rot = 0; b.cata = 0; b.vx = 0;
}
function OnDelete(msgId) {
	if (!V.removeOnDelete || !msgId) return;
	const b = blobs.find(o => !o.dead && o.msgIds && o.msgIds.includes(String(msgId)));
	if (b) Leave(b, 'pop');
}

// Récompenses de points de chaîne
function OnReward(u, title) {
	if (!V.rewardsEnabled) return;
	const t = String(title || '').trim().toLowerCase();
	for (let k = 1; k <= 4; k++) {
		const name = String(V[`reward${k}Name`] || '').trim().toLowerCase();
		if (name && name === t) RunEffect(V[`reward${k}Effect`], V[`reward${k}Target`], V[`reward${k}Duration`], u);
	}
}
const EFFECTS = ['saut', 'ola', 'seisme', 'disco', 'geant', 'arcenciel', 'relooking', 'couleur', 'catapulte'];
function RunEffect(effect, target, duration, u) {
	if (effect === 'aleatoire') effect = EFFECTS[Math.floor(R() * EFFECTS.length)];   // un effet tiré au hasard à chaque utilisation
	let who = null;
	if (u && PlatformOn(u) && !Ignored(u)) { who = FindBlob(u); if (!who && V.rewardSpawn) who = MakeBlob(u); }
	if (who) Wake(who);
	const live = Live().filter(b => !b.to);
	const single = ['geant', 'arcenciel', 'relooking', 'couleur', 'catapulte', 'disco', 'fierte'].includes(effect);
	let list = live;
	if (single && target === 'viewer') list = who ? [who] : [];
	else if (single && target === 'hasard') list = live.length ? [live[Math.floor(R() * live.length)]] : [];
	const d = Math.max(1, Number(duration) || 30);
	switch (effect) {
		case 'saut': list.forEach((b, i) => Schedule(i * .04, () => Jump(b, 470))); break;
		case 'ola': live.slice().sort((a, b) => a.x - b.x).forEach((b, i) => Schedule(i * .12, () => { Jump(b, 420); Poke(b, 1); })); break;
		case 'seisme': quake = 2.5; break;
		case 'disco':
			if (target === 'tous' || !list.length) { party = partyMax = d; live.forEach(b => { b.state = 'danse'; b.st = 1; }); }
			else list.forEach(b => { b.relook = d; b.style = 'disco'; Smoke(b); });
			break;
		case 'geant': list.forEach(b => { b.giant = d; Poke(b, 2); Jump(b, 300); }); break;
		case 'arcenciel': list.forEach(b => { b.rainbow = d; }); break;
		case 'relooking': list.forEach(b => {
			// Définitif : le nouveau style reste jusqu'à la fin du live
			const pool = CFG.styles.length > 1 ? CFG.styles : STYLE_LIST.filter(s => s !== 'photo');
			const choices = pool.filter(s => s !== b.style && !(s === 'photo' && b.noAvatar));
			const style = choices[Math.floor(R() * choices.length)] || 'standard';
			overrides.set(b.key, Object.assign(Override(b), { style }));
			Smoke(b); b.relook = 0; b.style = style; Poke(b, 1.5);
		}); break;
		case 'couleur': list.forEach(b => {
			// Définitif : une nouvelle couleur tirée au hasard, avec une 2e couleur assortie
			const h = Math.floor(R() * 360), main = HslToHex(h, 60 + R() * 25, 62 + R() * 10), second = HslToHex(h + 30 + R() * 30, 55, 80);
			overrides.set(b.key, Object.assign(Override(b), { color: main, second }));
			Smoke(b); b.rainbow = 0; ApplyColors(b); Poke(b, 1.5); Jump(b, 260);
		}); break;
		case 'fierte': Pride(list, d); break;
		case 'catapulte': list.forEach(b => { if (b.y >= 0 && !b.cata) { b.cata = .001; b.launched = false; b.state = 'idle'; b.st = 99; } }); break;
	}
}

///////////////////////
// STREAMER.BOT      //
///////////////////////

let sbClient = null, sbHost = null, sbPort = null;
const ROLE_TWITCH = { 1: 'viewer', 2: 'vip', 3: 'mod', 4: 'streamer' };
function TwitchUser(d) {
	const user = d.user || {};
	let role = ROLE_TWITCH[user.role] || 'viewer';
	if (role === 'viewer' && user.subscribed) role = 'sub';
	return User('twitch', user.login || d.user_login, user.name || d.user_name, { uid: user.id ? String(user.id) : '', color: user.color || '', role });
}
// Durée d'un timeout : nombre de secondes ou texte « hh:mm:ss »
function ParseSeconds(v) {
	if (typeof v === 'number') return v;
	const str = String(v || '');
	if (str.includes(':')) return str.split(':').map(Number).reduce((a, n) => a * 60 + (n || 0), 0);
	return Number(str) || 60;
}
function ConnectStreamerBot() {
	if (typeof StreamerbotClient === 'undefined') return;
	const host = V.address, port = V.port;
	if (sbClient && host === sbHost && port === sbPort) return; // pas de reconnexion inutile
	if (sbClient) { try { sbClient.disconnect(); } catch (e) { } }
	sbHost = host; sbPort = port;
	sbClient = new StreamerbotClient({
		host, port,
		onConnect: () => console.log(`[Blob viewers] Connecté à Streamer.bot (${host}:${port})`),
		onDisconnect: () => console.warn('[Blob viewers] Streamer.bot déconnecté')
	});
	const on = (ev, fn) => sbClient.on(ev, (r) => { try { fn(r.data || {}); } catch (e) { console.error('[Blob viewers]', ev, e); } });
	on('Twitch.ChatMessage', d => OnChat(TwitchUser(d), d.text || (d.message && d.message.message) || '', d.messageId));
	on('Twitch.Cheer', d => {
		const u = TwitchUser(d), bits = Number(d.bits || (d.message && d.message.bits) || 0) || ((String(d.text || '').match(/\d+/g) || []).map(Number).reduce((a, b) => a + b, 0));
		if (d.text) OnChat(u, d.text, d.messageId);
		OnCheer(u, bits);
	});
	on('Twitch.Follow', d => OnFollow(User('twitch', d.user_login, d.user_name)));
	on('Twitch.Sub', d => OnSub(TwitchUser(d)));
	on('Twitch.ReSub', d => OnSub(TwitchUser(d)));
	on('Twitch.GiftSub', d => OnSub(TwitchUser(d)));
	on('Twitch.Raid', d => OnRaid(User('twitch', d.from_broadcaster_user_login, d.from_broadcaster_user_name, { role: 'viewer' }), d.viewers));
	on('Twitch.RewardRedemption', d => OnReward(User('twitch', d.user_login, d.user_name), (d.reward && d.reward.title) || d.title || ''));
	on('Twitch.UserBanned', d => { const t = d.targetUser || {}; OnBan('twitch', t.login || t.name, t.id); });
	on('Twitch.UserTimedOut', d => { const t = d.targetUser || {}; OnTimeout('twitch', t.login || t.name, t.id, ParseSeconds(d.duration)); });
	on('Twitch.UserUntimedOut', d => { const t = d.targetUser || {}, o = FindTarget('twitch', t.login || t.name, t.id); if (o && o.to) o.to = .01; });
	on('Twitch.ChatMessageDeleted', d => OnDelete(d.messageId || d.targetMessageId));
	on('YouTube.Message', d => {
		const user = d.user || {}, role = user.isOwner ? 'streamer' : user.isModerator ? 'mod' : user.isSponsor ? 'sub' : 'viewer';
		OnChat(User('youtube', user.id || user.name, user.name, { uid: user.id || '', avatar: user.profileImageUrl || '', role }), d.message || '', d.eventId);
	});
	on('YouTube.NewSponsor', d => { const user = d.user || {}; OnSub(User('youtube', user.id || user.name, user.name, { uid: user.id || '', avatar: user.profileImageUrl || '' })); });
	on('YouTube.SuperChat', d => { const user = d.user || {}; OnCheer(User('youtube', user.id || user.name, user.name, { uid: user.id || '', avatar: user.profileImageUrl || '' }), (parseFloat(String(d.amount || '').replace(',', '.').replace(/[^\d.]/g, '')) || 1) * 100); });
}

// Kick : connexion directe au chat (comme le multichat)
const KICK_WS = 'wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=7.6.0&flash=false';
let kickSocket = null, kickFor = '';
async function ConnectKick() {
	const name = V.showKick ? String(V.kickUsername || '').trim() : '';
	if (name === kickFor) return;
	kickFor = name;
	if (kickSocket) { kickSocket.onclose = null; try { kickSocket.close(); } catch (e) { } kickSocket = null; }
	if (!name) return;
	const ids = await GetKickIds(name);
	if (!ids || kickFor !== name) return;
	const sock = new WebSocket(KICK_WS); kickSocket = sock;
	sock.onclose = () => { if (kickSocket === sock) { kickFor = ''; setTimeout(ConnectKick, 5000); } };
	sock.onmessage = (msg) => {
		try {
			const data = JSON.parse(msg.data);
			if (data.event === 'pusher:connection_established') {
				[`chatroom_${ids.chatroomId}`, `chatrooms.${ids.chatroomId}`, `chatrooms.${ids.chatroomId}.v2`, `channel_${ids.channelId}`]
					.forEach(channel => sock.send(JSON.stringify({ event: 'pusher:subscribe', data: { channel } })));
				return;
			}
			const a = JSON.parse(data.data || '{}'), ev = String(data.event || '').split('\\').pop();
			if (ev === 'ChatMessageEvent') {
				const s = a.sender || {}, badges = ((s.identity && s.identity.badges) || []).map(b => b.type);
				const role = badges.includes('broadcaster') ? 'streamer' : badges.includes('moderator') ? 'mod' : badges.includes('vip') ? 'vip' : (badges.includes('subscriber') || badges.includes('founder')) ? 'sub' : 'viewer';
				OnChat(User('kick', s.slug || s.username, s.username, { uid: s.id ? String(s.id) : '', color: (s.identity && s.identity.color) || '', role }), a.content || '', a.id);
			}
			else if (ev === 'SubscriptionEvent') OnSub(User('kick', a.username, a.username));
			else if (ev === 'GiftedSubscriptionsEvent') OnSub(User('kick', a.gifter_username, a.gifter_username));
			else if (ev === 'RewardRedeemedEvent') OnReward(User('kick', a.username, a.username), a.reward_title);
			else if (ev === 'StreamHostEvent') OnRaid(User('kick', a.host_username, a.host_username), a.number_viewers);
			else if (ev === 'MessageDeletedEvent') OnDelete(a.message && a.message.id);
			else if (ev === 'UserBannedEvent') {
				const t = a.user || {};
				if (a.permanent || !a.expires_at) OnBan('kick', t.slug || t.username, t.id);
				else OnTimeout('kick', t.slug || t.username, t.id, (new Date(a.expires_at) - Date.now()) / 1000 || (a.duration || 1) * 60);
			}
		} catch (e) { }
	};
}

// TikTok : TikFinity (logiciel local)
let tikSocket = null;
function ConnectTikTok() {
	if (!V.showTikTok) { if (tikSocket) { tikSocket.onclose = null; try { tikSocket.close(); } catch (e) { } tikSocket = null; } return; }
	if (tikSocket) return;
	const sock = new WebSocket('ws://localhost:21213/'); tikSocket = sock;
	sock.onclose = () => { if (tikSocket === sock) { tikSocket = null; setTimeout(ConnectTikTok, 3000); } };
	sock.onmessage = (msg) => {
		try {
			const { event, data } = JSON.parse(msg.data), d = data || {};
			const u = User('tiktok', d.uniqueId || d.userId || d.nickname, d.nickname || d.uniqueId, { uid: d.userId ? String(d.userId) : '', avatar: d.profilePictureUrl || '', role: d.isModerator ? 'mod' : d.isSubscriber ? 'sub' : 'viewer' });
			if (event === 'chat') OnChat(u, d.comment || '', d.msgId);
			else if (event === 'follow') OnFollow(u);
			else if (event === 'subscribe') OnSub(u);
			else if (event === 'gift' && (d.giftType !== 1 || d.repeatEnd)) OnCheer(u, (d.diamondCount || 1) * (d.repeatCount || 1) * 10);
		} catch (e) { }
	};
}

////////////
// BOUCLE //
////////////

// Demi-largeur occupée par un blob : son corps ou son pseudo, le plus large des deux
function HalfWidth(b) { return Math.max(b.r * b.sh.a[0] * b.S * .85, V.showName ? (b.labelW || 0) / 2 + 3 : 0); }

let last = 0;
function Frame(now) {
	const dt = Math.min(.033, last ? (now - last) / 1000 : .016); last = now; NOW += dt; const t = NOW;
	for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].t <= NOW) { const fn = tasks[i].fn; tasks.splice(i, 1); try { fn(); } catch (e) { } }
	if (party > 0) { party = Math.max(0, party - dt); }
	x.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
	x.clearRect(0, 0, W, H);
	if (quake > 0) {
		quake -= dt; const a = 6 * CFG.scale * Math.min(1, quake); x.translate((R() - .5) * a, (R() - .5) * a);
		if (R() < dt * 8) { const l = Live(); const b = l[Math.floor(R() * l.length)]; if (b) { Jump(b, 120 + R() * 160); Poke(b, 2); } }
	}
	DrawWeather(t);
	if (party > 0) PartyBall(t);
	PrideHearts(dt);
	blobs.forEach(b => Update(b, dt, t));
	// Les blobs se poussent doucement pour ne pas se superposer
	for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) {
		const a = blobs[i], c = blobs[j]; if (a.p === c || a.ban || c.ban || a.cata || c.cata) continue;
		const dx = c.x - a.x, min = HalfWidth(a) + HalfWidth(c);
		if (Math.abs(dx) < min) { const push = (min - Math.abs(dx)) * Math.min(1, dt * 3) * (dx < 0 ? -1 : 1); if (!a.to) a.x -= push / 2; if (!c.to) c.x += push / 2; }
	}
	for (let i = blobs.length - 1; i >= 0; i--) if (blobs[i].dead) blobs.splice(i, 1);
	const order = blobs.slice().sort((a, c) => a.r * a.S - c.r * c.S), Ms = new Map();
	order.forEach(b => { if (b.style === 'disco') DiscoSpots(b, Metrics(b, t), t); });
	order.forEach(b => Ms.set(b, DrawBlob(b, t)));
	for (let i = parts.length - 1; i >= 0; i--) {
		const p = parts[i]; p.life -= dt; if (p.life <= 0) { parts.splice(i, 1); continue; }
		p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
		if (p.bounce !== undefined && p.y > G) { p.y = G; p.vy *= -p.bounce; p.vx *= .7; p.vr *= .6; if (Math.abs(p.vy) < 40) { p.vy = 0; p.vr = 0; } }
		DrawParticle(p);
	}
	order.forEach(b => { const M = Ms.get(b); if (M && !b.dead) DrawTexts(b, M); });
	requestAnimationFrame(Frame);
}

/////////////////////////
// APERÇU ET TESTS     //
/////////////////////////

const DEMO = [['LunaPixel', 'twitch', 'viewer', '#FF69B4'], ['Moumou', 'kick', 'viewer', '#9ACD32'], ['TartiFlette', 'youtube', 'viewer', ''], ['Grenadine', 'tiktok', 'viewer', ''],
	['Nova42', 'twitch', 'sub', '#8A2BE2'], ['VIP_Choupi', 'twitch', 'vip', '#1E90FF'], ['Modo_Bernard', 'twitch', 'mod', '#00FF7F'], ['LaStreameuse', 'twitch', 'streamer', '#FF4500'],
	['Praline', 'twitch', 'viewer', '#DAA520'], ['Zorglub', 'youtube', 'viewer', ''], ['Mimi_Kawai', 'tiktok', 'viewer', '']];
const DEMO_MSGS = ['salut tout le monde', 'GG', 'mdrrr', 'c koi ce jeu', 'premier !', 'trop mignon', 'lets gooo', 'hydrate-toi', 'ce boss est abusé', 'bonne soirée', 'wsh la team', 'incroyable ce clip', 'je suis là depuis le début et je ne regrette rien'];
function DemoUser(i) { const d = DEMO[i % DEMO.length]; return User(d[1], d[0], d[0], { role: d[2], color: d[3], demo: true }); }
function RandomDemo() { let u; do u = DemoUser(Math.floor(R() * DEMO.length)); while (u.role === 'streamer' && !V.showStreamer); return u; }
function PickLive(filter) { const l = Live().filter(filter || (() => true)); return l[Math.floor(R() * l.length)]; }
function SeedDemo() { DEMO.forEach((d, i) => { if (d[2] === 'streamer' && !V.showStreamer) return; const b = MakeBlob(DemoUser(i), false); b.x = XMIN + 60 + i * (XMAX - XMIN - 120) / (DEMO.length - 1); }); }
function DemoTick() { if (!ws.demo) return; const u = RandomDemo(); OnChat(u, DEMO_MSGS[Math.floor(R() * DEMO_MSGS.length)]); Schedule(3 + R() * 4, DemoTick); }

// Fonctions appelées par les boutons de la section Test de la page de paramétrage
// Nouveau viewer de test : pseudo, plateforme et couleur tirés au hasard ; il tombe du ciel comme un vrai
const TEST_A = ['Bulle', 'Mochi', 'Kiwi', 'Pixel', 'Tofu', 'Ziggy', 'Cosmo', 'Praline', 'Nougat', 'Pistache', 'Biscotte', 'Gaufre', 'Litchi', 'Myrtille'];
const TEST_B = ['', '_TV', '42', 'Gamer', '_fr', '777', 'Lol', '_off', 'Twitch', '99'];
const TEST_COLORS = ['#FF0000', '#0000FF', '#008000', '#B22222', '#FF7F50', '#9ACD32', '#FF4500', '#2E8B57', '#DAA520', '#D2691E', '#5F9EA0', '#1E90FF', '#FF69B4', '#8A2BE2', '#00FF7F'];
function AddTestBlob(delay = 0) {
	const plats = ['twitch', 'twitch', 'twitch', 'kick', 'youtube', 'tiktok'], plat = plats[Math.floor(R() * plats.length)];
	const name = TEST_A[Math.floor(R() * TEST_A.length)] + TEST_B[Math.floor(R() * TEST_B.length)] + (R() < .5 ? Math.floor(R() * 100) : '');
	const color = (plat === 'twitch' || plat === 'kick') ? TEST_COLORS[Math.floor(R() * TEST_COLORS.length)] : '';
	Schedule(delay, () => OnChat(User(plat, name, name, { color, demo: true }), DEMO_MSGS[Math.floor(R() * DEMO_MSGS.length)]));
}

Object.assign(window, {
	TestAddBlob: () => AddTestBlob(),
	TestAddFive: () => { for (let i = 0; i < 5; i++) AddTestBlob(i * .35); },
	TestMessage: () => OnChat(RandomDemo(), DEMO_MSGS[Math.floor(R() * DEMO_MSGS.length)]),
	TestVip: () => OnChat(DemoUser(5), 'les lunettes, c\'est la classe'),
	TestMod: () => OnChat(DemoUser(6), 'on reste gentil le chat'),
	TestStreamer: () => OnChat(DemoUser(7), 'coucou la commu !'),
	TestFollow: () => { const n = 'Nouveau' + Math.floor(100 + R() * 900); OnFollow(User('twitch', n, n, { demo: true })); },
	TestSub: () => { const b = PickLive(o => o.role !== 'streamer'); OnSub(b ? User(b.plat, b.login, b.name, { demo: b.demo }) : RandomDemo()); },
	TestRaid: () => { const n = 'Raideuse_' + Math.floor(R() * 99); OnRaid(User('twitch', n, n, { demo: true }), 42); },
	TestCheer100: () => OnCheer(RandomDemo(), 100),
	TestCheer1000: () => OnCheer(RandomDemo(), 1000),
	TestCheer10000: () => OnCheer(RandomDemo(), 10000),
	TestTimeout: () => { const b = PickLive(o => o.role !== 'streamer' && !o.to); if (b) { const was = V.timeoutGray; V.timeoutGray = true; OnTimeout(b.plat, b.login, b.uid, 10); V.timeoutGray = was; } },
	TestBan: () => { const b = PickLive(o => o.role !== 'streamer'); if (b) OnBan(b.plat, b.login, b.uid); },
	TestIdle: () => blobs.forEach(b => { b.last -= V.sleepDelay * 60 + 1; }),
	TestPride: () => Pride(Live(), V.prideDuration),
	TestClear: () => { blobs.length = 0; parts.length = 0; party = 0; quake = 0; },
	TestReward1: () => TestReward(1), TestReward2: () => TestReward(2), TestReward3: () => TestReward(3), TestReward4: () => TestReward(4)
});
function TestReward(k) { const b = PickLive(); RunEffect(V[`reward${k}Effect`], V[`reward${k}Target`], V[`reward${k}Duration`], b ? User(b.plat, b.login, b.name, { demo: b.demo }) : RandomDemo()); }

// Réglages modifiés dans la page de paramétrage : la scène se met à jour sans rechargement
function ApplySettings() {
	V = ws.values;
	BuildConfig();
	UpdateGround();
	blobs.forEach(b => ApplyLook(b));
	if (!V.showStreamer) blobs.forEach(b => { if (b.role === 'streamer') Leave(b, 'pop'); });
	ConnectStreamerBot();   // ne se reconnecte que si l'adresse ou le port changent
	ConnectKick();
	ConnectTikTok();
}

(async function Start() {
	try {
		ws = await WidgetSettings.load('settings/settings.json', () => ApplySettings());
	} catch (e) {
		console.error('[Blob viewers] Réglages illisibles :', e);
		return;
	}
	V = ws.values;
	BuildConfig();
	Resize();
	window.addEventListener('resize', Resize);
	ApplySettings();
	if (ws.demo) { SeedDemo(); Schedule(2, DemoTick); }
	requestAnimationFrame(Frame);
})();
