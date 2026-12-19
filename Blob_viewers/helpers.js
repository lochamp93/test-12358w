// Blob viewers : petites fonctions utilitaires (couleurs, hasard stable, plateformes)
'use strict';

// Couleur HSL en chaîne CSS (teinte bouclée, saturation et luminosité bornées)
function HSL(h, s, l, a = 1) {
	return `hsla(${((h % 360) + 360) % 360},${Math.max(0, Math.min(100, s))}%,${Math.max(0, Math.min(100, l))}%,${a})`;
}

// [teinte, saturation, luminosité] vers #rrggbb
function HslToHex(h, s, l) {
	h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
	const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
	return '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

// #rrggbb (ou #rgb) vers [teinte, saturation, luminosité] ; null si invalide
function HexToHSL(hex) {
	let s = String(hex || '').trim().replace('#', '');
	if (s.length === 3) s = s.split('').map(c => c + c).join('');
	if (!/^[0-9a-f]{6}/i.test(s)) return null;
	const n = parseInt(s.slice(0, 6), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
	const M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2;
	let h = 0, sat = 0;
	if (M !== m) {
		const d = M - m;
		sat = l > .5 ? d / (2 - M - m) : d / (M + m);
		h = M === r ? (g - b) / d + (g < b ? 6 : 0) : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
		h *= 60;
	}
	return [h, sat * 100, l * 100];
}

// Hachage stable d'un pseudo (FNV-1a) : le même viewer a toujours le même blob
function HashString(str) {
	let h = 2166136261;
	for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
	return h >>> 0;
}

// Pseudo-hasard stable entre 0 et 1 à partir d'un nombre
function Rnd(k) { const s = Math.sin(k * 127.1 + 311.7) * 43758.5; return s - Math.floor(s); }

// Liste « a, b ,c » en tableau en minuscules
function SplitList(text) {
	return String(text || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
}

// Identifiants Kick (chatroom) à partir du pseudo, comme le multichat
async function GetKickIds(username) {
	for (const name of [username, username.replace(/_/g, '-')]) {
		try {
			const response = await fetch(`https://kick.com/api/v2/channels/${name}`);
			if (!response.ok) continue;
			const data = await response.json();
			if (data.chatroom && data.chatroom.id) return { chatroomId: data.chatroom.id, channelId: data.chatroom.channel_id };
		} catch (e) { }
	}
	console.warn('[Blob viewers] Chaîne Kick introuvable :', username);
	return null;
}

// Photo de profil d'un viewer (adresse de l'image, '' si introuvable). Résultats gardés en mémoire.
const avatarCache = new Map();
async function GetAvatarURL(platform, login, known) {
	if (known) return known;
	const key = `${platform}:${login}`;
	if (avatarCache.has(key)) return avatarCache.get(key);
	let url = '';
	try {
		if (platform === 'twitch') {
			const r = await fetch('https://decapi.me/twitch/avatar/' + encodeURIComponent(login));
			const t = (await r.text()).trim();
			if (r.ok && /^https?:\/\//.test(t)) url = t;
		} else if (platform === 'kick') {
			const r = await fetch('https://kick.com/api/v2/channels/' + encodeURIComponent(login));
			if (r.ok) { const d = await r.json(); url = (d.user && d.user.profile_pic) || ''; }
		}
	} catch (e) { }
	avatarCache.set(key, url);
	return url;
}

// Image chargée une seule fois (icônes de plateformes, gemmes, photos)
const imageCache = new Map();
function LoadImage(src) {
	if (!src) return null;
	if (imageCache.has(src)) return imageCache.get(src);
	const img = new Image();
	img.decoding = 'async';
	img.onerror = () => { img.failed = true; };
	img.src = src;
	imageCache.set(src, img);
	return img;
}
function ImageReady(img) { return !!(img && img.complete && img.naturalWidth > 0 && !img.failed); }
