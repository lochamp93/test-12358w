// Chat des maisons : rendu du texte et messages d'exemple

function Escape(text) {
	return String(text === undefined || text === null ? '' : text)
		.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Texte du message avec les emotes en images
function MessageHTML(msg) {
	if (!msg.parts.length) return Escape(msg.text);
	return msg.parts.map(p => {
		const url = String((p && (p.imageUrl || p.image)) || '');
		if (p && p.type !== 'text' && /^https:\/\//.test(url)) {
			const big = url.replace(/(\/emoticons\/v2\/.+)\/[12]\.0$/, '$1/3.0');
			// Cheer : le nombre de bits suit l'image
			const bits = p.type === 'cheer' && p.bits ? Escape(p.bits) : '';
			return `<img class="emote" src="${Escape(big)}" alt="${Escape(p.text)}">${bits}`;
		}
		return Escape(p && p.text);
	}).join('');
}

const avatars = new Map();
function Avatar(login) {
	if (!avatars.has(login)) {
		avatars.set(login, fetch('https://decapi.me/twitch/avatar/' + encodeURIComponent(login))
			.then(r => r.text()).then(t => (/^https:\/\//.test(t.trim()) ? t.trim() : ''))
			.catch(() => { avatars.delete(login); return ''; }));
	}
	return avatars.get(login);
}

const DEMO_BADGES = {
	mod: 'https://static-cdn.jtvnw.net/badges/v1/3267646d-33f0-4b17-b3df-f923a41db1d0/3',
	vip: 'https://static-cdn.jtvnw.net/badges/v1/b817aba4-fad8-49e2-b88a-7cc744dfa6ec/3'
};
const DEMO = [
	{ name: 'PixelPanda', house: 'gryffondor', text: 'On fonce, on réfléchira après', badges: [DEMO_BADGES.vip] },
	{ name: 'Nougatine', house: 'serdaigle', text: 'La réponse à l’énigme, c’est l’écho' },
	{ name: 'Le_Grand_Marmiton', house: 'serpentard', text: 'Dix points pour nous, évidemment', badges: [DEMO_BADGES.mod] },
	{ name: 'Biscotte', house: 'poufsouffle', text: 'J’ai ramené des gâteaux pour tout le monde' }
];
const DEMO_MUGGLE = { name: 'Camomille', house: '', text: 'Je ne sais pas encore où aller' };
const DEMO_LONG = { name: 'PixelPanda', house: 'gryffondor', text: 'Si on passe par la serre, puis par le couloir du troisième étage, on évite les préfets et on arrive à la bibliothèque avant la fermeture, à condition que personne ne parle aux tableaux cette fois' };
