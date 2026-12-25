/*
 * maisons.js : outils partagés par les widgets « Chat des maisons » et « Sabliers » (overlays et dock).
 * Lecture de la variable Streamer.bot « maisons », connexion, collecte des événements Twitch
 * (récompense du Choixpeau, commande des points) et couleurs lisibles des maisons.
 */
const Maisons = (function () {
	'use strict';
	const VARIABLE = 'maisons';
	const IDS = ['gryffondor', 'serpentard', 'serdaigle', 'poufsouffle'];
	const NAMES = { gryffondor: 'Gryffondor', serpentard: 'Serpentard', serdaigle: 'Serdaigle', poufsouffle: 'Poufsouffle' };
	const API = 2; // version attendue de l'action Streamer.bot
	const BASE = document.currentScript.src.replace(/utils\/maisons\.js.*$/, '');

	const crest = (house) => `${BASE}resources/maisons/${house}.svg?v=2`;

	function parse(raw) {
		let d = raw;
		if (typeof raw === 'string') { try { d = JSON.parse(raw); } catch (e) { d = null; } }
		if (!d || typeof d !== 'object') return null;
		const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
		const points = obj(d.points);
		return {
			updated: Number(d.updated) || 0, config: obj(d.config), students: obj(d.students),
			points: Object.fromEntries(IDS.map(h => [h, Math.max(0, Number(points[h]) || 0)])),
			history: Array.isArray(d.history) ? d.history : [], lastSort: d.lastSort || null, discord: obj(d.discord), api: Number(d.api) || 0
		};
	}

	const empty = () => parse({});

	// Maison d'un viewer : identifiant Twitch d'abord, sinon pseudo (élève ajouté à la main dans le dock)
	function houseOf(state, userId, login) {
		if (!state) return '';
		const s = (userId && state.students[userId]) || state.students['login:' + String(login || '').toLowerCase()];
		return s && NAMES[s.house] ? s.house : '';
	}

	// ---------- Événements Twitch ----------

	// Message du chat (différentes formes selon la version de Streamer.bot)
	function chatMessage(d) {
		const u = d.user || {};
		const m = d.message && typeof d.message === 'object' ? d.message : {};
		const text = String(typeof d.text === 'string' ? d.text : (typeof d.message === 'string' ? d.message : (m.message || m.text || '')));
		const list = Array.isArray(u.badges) ? u.badges : (Array.isArray(m.badges) ? m.badges : []);
		const names = list.map(b => String((b && (b.name || b.setId)) || b || '').toLowerCase());
		const role = Number(u.role) || 1;
		let level = 10;
		if (role >= 2 || u.isVip || names.includes('vip')) level = 20;
		if (role >= 3 || u.isModerator || names.includes('moderator') || names.includes('lead_moderator')) level = 30;
		if (role >= 4 || u.isBroadcaster || names.includes('broadcaster')) level = 40;
		const login = String(u.login || m.username || d.userName || '').toLowerCase();
		return {
			id: String(d.messageId || m.msgId || m.id || d.msgId || ''),
			userId: String(u.id || m.userId || d.userId || ''),
			login, name: String(u.name || m.displayName || login), level, text,
			badges: list.map(b => String((b && (b.imageUrl || b.image || b.url)) || '')).filter(x => /^https:\/\//.test(x)),
			parts: Array.isArray(d.parts) ? d.parts : (Array.isArray(m.parts) ? m.parts : [])
		};
	}

	function redemption(d) {
		const u = d.user && typeof d.user === 'object' ? d.user : {};
		const r = d.reward && typeof d.reward === 'object' ? d.reward : {};
		const login = String(d.user_login || d.userLogin || u.login || d.userName || '').toLowerCase();
		return {
			title: String(r.title || r.name || d.rewardName || d.rewardTitle || d.title || '').trim(),
			rewardId: String(r.id || d.rewardId || d.reward_id || ''),
			id: String(d.id || d.redemptionId || d.redemption_id || ''),
			input: String(d.user_input || d.userInput || d.rawInput || d.input || '').trim(),
			login, name: String(d.user_name || d.displayName || u.name || login),
			userId: String(d.user_id || d.userId || u.id || '')
		};
	}

	const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

	/*
	 * Connexion à Streamer.bot.
	 * o : { host, port, getAction, publish: () => réglages à publier | null, passive, onState, onStatus, onChat, onReward, on }
	 *  passive : aperçu de la page de paramétrage, rien n'est envoyé à Streamer.bot
	 */
	function connect(o) {
		let connected = false, closed = false, state = null, timer = null;
		let lastSent = '', lastSentAt = 0;
		const authors = new Map(); // auteur des derniers messages (pour les suppressions)
		const send = (args) => (connected && !o.passive ? client.doAction({ name: o.getAction() }, args) : Promise.resolve(null))
			.catch(e => { console.error('[Maisons] Action impossible :', e); return null; });

		function setState(raw) {
			const next = parse(raw);
			if (closed || !next || (state && next.updated < state.updated)) return;
			state = next;
			o.onState(state);
			checkVersion();
			queuePublish();
		}
		// Données enregistrées par une ancienne action : une sauvegarde sans changement suffit à la
		// nouvelle pour y inscrire sa version (réessayé tant que l'action n'est pas réimportée)
		let probe = null;
		function checkVersion() {
			if (o.passive || !state.updated || state.api >= API) { clearTimeout(probe); probe = null; return; }
			if (probe) return;
			send({ mode: 'config', config: '{}' });
			probe = setTimeout(() => { probe = null; if (!closed && connected) checkVersion(); }, 10000);
		}
		async function refresh() {
			try {
				const r = await client.getGlobal(VARIABLE, true);
				if (r && r.status === 'ok' && r.variable && r.variable.value) { setState(r.variable.value); return; }
			} catch (e) { } // variable absente : Streamer.bot répond par une erreur
			if (closed) return;
			if (!state) { state = empty(); o.onState(state); }
			queuePublish();
		}
		// Les réglages utiles à l'action sont publiés quand ils diffèrent de ceux enregistrés
		function queuePublish() {
			if (o.passive || !o.publish) return;
			clearTimeout(timer);
			timer = setTimeout(() => {
				const cfg = o.publish();
				if (!connected || !state || !cfg) return;
				if (!Object.keys(cfg).some(k => JSON.stringify(cfg[k]) !== JSON.stringify(state.config[k]))) return;
				// Ancienne action qui ignore un réglage : on n'insiste que toutes les 20 secondes
				const json = JSON.stringify(cfg);
				if (json === lastSent && Date.now() - lastSentAt < 20000) { timer = setTimeout(queuePublish, 20000); return; }
				lastSent = json;
				lastSentAt = Date.now();
				send({ mode: 'config', config: json });
			}, 600);
		}

		const client = new StreamerbotClient({
			host: o.host, port: o.port,
			onConnect: () => { if (closed) return; connected = true; if (o.onStatus) o.onStatus(true); refresh(); },
			onDisconnect: () => { connected = false; if (!closed && o.onStatus) o.onStatus(false); }
		});
		client.on('General.Custom', ({ data }) => { if (data && data.source === VARIABLE) setState(data.data); });
		client.on('Twitch.ChatMessage', ({ data }) => {
			if (closed || !data) return;
			const msg = chatMessage(data);
			if (msg.id) authors.set(msg.id, { userId: msg.userId, login: msg.login });
			if (authors.size > 1000) authors.delete(authors.keys().next().value);
			const word = msg.text.trim().split(/\s+/)[0];
			if (state && word && [state.config.command, state.config.houseCommand].some(c => c && same(word, c)))
				send({ mode: 'command', msgId: 'cmd:' + msg.id, text: msg.text, by: msg.name, level: String(msg.level) });
			if (o.onChat) o.onChat(msg);
		});
		client.on('Twitch.RewardRedemption', ({ data }) => {
			if (closed || !data) return;
			const r = redemption(data);
			const wanted = (state && state.config.rewardName) || '';
			if (!wanted || !same(r.title, wanted)) return;
			send({
				mode: 'sort', msgId: 'rw:' + (r.id || r.login + ':' + r.input), rewardId: r.rewardId, redemptionId: r.id,
				userId: r.userId, login: r.login, name: r.name, input: r.input
			});
			if (o.onReward) o.onReward(r);
		});

		// Évènements qui donnent ou retirent des points (barème appliqué par l'action)
		const event = (kind, who, key, count) => {
			const u = who || {};
			const userId = String(u.id || u.userId || ''), login = String(u.login || '').toLowerCase();
			if (closed || !state || (!userId && !login)) return;
			send({ mode: 'event', kind, userId, login, key: String(key || ''), count: String(count || 1) });
		};
		const target = (d) => d.targetUser || d.target_user || { id: d.target_user_id || d.targetUserId, login: d.target_user_login || d.targetUserLogin };
		const sub = (d) => {
			if (d.isGift || d.is_gift || d.isFromSharedChatGuest) return;
			const tier = d.isPrime || d.is_prime ? '1' : String(d.sub_tier || d.subTier || '').replace(/\D/g, '').charAt(0);
			event(tier === '2' || tier === '3' ? 'sub' + tier : 'sub1', d.user, '');
		};
		client.on('Twitch.Sub', ({ data }) => sub(data || {}));
		client.on('Twitch.ReSub', ({ data }) => sub(data || {}));
		// Gift bomb : un évènement avec le total, puis un par abonnement ; seul le total compte
		client.on('Twitch.GiftBomb', ({ data: d }) => { if (d && !d.isFromSharedChatGuest) event('gift', d.user, 'bomb' + (d.id || ''), d.total); });
		client.on('Twitch.GiftSub', ({ data: d }) => {
			if (!d || d.fromCommunitySubGift || d.isFromSharedChatGuest) return;
			const r = d.recipient || {};
			event('gift', d.user, r.id || r.login);
		});
		client.on('Twitch.ChatMessageDeleted', ({ data: d }) => {
			if (!d) return;
			const id = String(d.messageId || d.targetMessageId || '');
			event('delete', authors.get(id) || target(d), id);
		});
		client.on('Twitch.UserTimedOut', ({ data }) => event('timeout', target(data || {})));
		client.on('Twitch.UserBanned', ({ data }) => event('ban', target(data || {})));
		Object.entries(o.on || {}).forEach(([name, fn]) => client.on(name, ({ data }) => { if (!closed && data) fn(data); }));

		return {
			client, send, refresh, publish: queuePublish,
			get connected() { return connected; },
			close() { closed = true; clearTimeout(timer); clearTimeout(probe); try { client.disconnect(); } catch (e) { } }
		};
	}

	// ---------- Couleurs ----------

	function rgb(hex) {
		let h = String(hex || '').replace('#', '');
		if (h.length < 6) h = h.split('').map(c => c + c).join('');
		const n = parseInt(h.slice(0, 6), 16) || 0;
		return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
	}
	function hsl(hex) {
		const [r, g, b] = rgb(hex).map(v => v / 255);
		const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
		if (!d) return [0, 0, l];
		const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
		const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
		return [h / 6, s, l];
	}
	function hex(h, s, l) {
		const f = (n) => {
			const k = (n + h * 12) % 12;
			return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
		};
		return '#' + f(0) + f(8) + f(4);
	}
	function luminance(c) {
		const v = rgb(c).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
		return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
	}
	function contrast(a, b) {
		const x = luminance(a), y = luminance(b);
		return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
	}
	// Même teinte, éclaircie ou assombrie juste assez pour être lisible sur le fond donné
	function readable(color, bg, min) {
		if (contrast(color, bg) >= min) return color;
		let [h, s, l] = hsl(color);
		if (s > 0.15) s = Math.max(s, 0.62);
		const dir = luminance(bg) < 0.18 ? 1 : -1;
		for (l += dir * 0.02; l > 0 && l < 1; l += dir * 0.02) {
			const c = hex(h, s, l);
			if (contrast(c, bg) >= min) return c;
		}
		return dir > 0 ? '#ffffff' : '#000000';
	}

	// Couleurs des maisons lues dans les réglages du chat (id « gryffondorColor », « gryffondorColor2 »…)
	const colorsFrom = (values) => Object.fromEntries(IDS.map(h => [h, [values[h + 'Color'], values[h + 'Color2']]]));

	return { VARIABLE, API, IDS, NAMES, crest, parse, empty, houseOf, connect, readable, contrast, hsl, hex, colorsFrom };
})();
