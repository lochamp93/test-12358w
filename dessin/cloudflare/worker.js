/*
 * Hébergement des dessins et des captures ShareX (Cloudflare Workers + KV, offre gratuite).
 *
 * POST /            dessin envoyé par la page (PNG), renvoie { url }
 * POST /capture     capture envoyée par ShareX (en-tête Authorization = CLE_SHAREX), renvoie { url }
 * GET  /<id>.png    renvoie l'image
 *
 * Liaison KV à créer dans le Worker : nom de variable DESSINS.
 * Pour ShareX : secret CLE_SHAREX (mot de passe au choix, jamais écrit dans ce fichier).
 * Dessins supprimés au bout de 7 jours, captures au bout de 90 jours.
 */
const SITES = ['https://lochamp93.github.io'];	// pages autorisées à envoyer un dessin
const KEEP_DAYS = 7;
const MAX_BYTES = 2 * 1024 * 1024;	// 2 Mo
const MAX_PER_HOUR = 30;			// dessins par personne et par heure

const CAPTURE_KEEP_DAYS = 90;
const CAPTURE_MAX_BYTES = 20 * 1024 * 1024;	// 20 Mo (KV accepte 25 Mo au plus)

const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// Format réel de l'image, d'après ses premiers octets
function imageType(body) {
	const b = new Uint8Array(body.slice(0, 12));
	const text = String.fromCharCode(...b);
	if (b.length >= 8 && PNG.every((n, i) => b[i] === n)) return 'png';
	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
	if (text.startsWith('GIF8')) return 'gif';
	if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
	return '';
}

function randomId() {
	const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
	return Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => chars[n % 32]).join('');
}

// Adresse IP hachée : elle n'est jamais enregistrée en clair, et l'entrée expire au bout d'une heure
async function visitorKey(request) {
	const hour = Math.floor(Date.now() / 3600000);
	const text = `${request.headers.get('CF-Connecting-IP') || ''}|${hour}`;
	const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return 'limite:' + Array.from(new Uint8Array(hash).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function save(request, env, reply) {
	if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return reply({ error: 'Le dessin est trop lourd.' }, 413);
	const key = await visitorKey(request);
	const count = Number(await env.DESSINS.get(key)) || 0;
	if (count >= MAX_PER_HOUR) return reply({ error: 'Trop de dessins envoyés. Réessayez dans une heure.' }, 429);

	const body = await request.arrayBuffer();
	if (body.byteLength > MAX_BYTES) return reply({ error: 'Le dessin est trop lourd.' }, 413);
	const head = new Uint8Array(body.slice(0, 8));
	if (body.byteLength < 8 || !PNG.every((b, i) => head[i] === b)) return reply({ error: 'Seules les images PNG sont acceptées.' }, 415);

	const id = randomId();
	await env.DESSINS.put('dessin:' + id, body, { expirationTtl: KEEP_DAYS * 86400 });
	await env.DESSINS.put(key, String(count + 1), { expirationTtl: 3600 });
	return reply({ url: `${new URL(request.url).origin}/${id}.png` }, 201);
}

async function saveCapture(request, env, reply) {
	if (!env.CLE_SHAREX || request.headers.get('Authorization') !== env.CLE_SHAREX) return reply({ error: 'Clé ShareX incorrecte.' }, 401);
	if (Number(request.headers.get('Content-Length')) > CAPTURE_MAX_BYTES) return reply({ error: 'La capture est trop lourde.' }, 413);
	const body = await request.arrayBuffer();
	if (body.byteLength > CAPTURE_MAX_BYTES) return reply({ error: 'La capture est trop lourde.' }, 413);
	const type = imageType(body);
	if (!type) return reply({ error: 'Seules les images sont acceptées.' }, 415);
	const name = `${randomId()}.${type}`;
	await env.DESSINS.put('capture:' + name, body, { expirationTtl: CAPTURE_KEEP_DAYS * 86400 });
	return reply({ url: `${new URL(request.url).origin}/${name}` }, 201);
}

export default {
	async fetch(request, env) {
		const origin = request.headers.get('Origin') || '';
		const allowed = SITES.includes(origin);
		const cors = allowed ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {};
		const reply = (data, status) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
		const { pathname } = new URL(request.url);

		if (request.method === 'OPTIONS')
			return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' } });

		if (request.method === 'POST' && pathname === '/') {
			if (!allowed) return reply({ error: 'Envoi non autorisé depuis ce site.' }, 403);
			// Dépassement du quota gratuit de la journée : KV renvoie une erreur
			try { return await save(request, env, reply); }
			catch (e) { return reply({ error: 'L’hébergement des dessins est indisponible pour le moment.' }, 503); }
		}

		if (request.method === 'POST' && pathname === '/capture') {
			try { return await saveCapture(request, env, reply); }
			catch (e) { return reply({ error: 'L’hébergement est indisponible pour le moment.' }, 503); }
		}

		const match = pathname.match(/^\/([a-z0-9]{12})\.(png|jpg|gif|webp)$/);
		if (match && (request.method === 'GET' || request.method === 'HEAD')) {
			const image = (match[2] === 'png' && await env.DESSINS.get('dessin:' + match[1], 'arrayBuffer'))
				|| await env.DESSINS.get(`capture:${match[1]}.${match[2]}`, 'arrayBuffer');
			if (image) return new Response(request.method === 'HEAD' ? null : image, {
				headers: {
					'Content-Type': TYPES[match[2]],
					'Cache-Control': 'public, max-age=86400',
					'Access-Control-Allow-Origin': '*',
					'X-Content-Type-Options': 'nosniff',
				},
			});
		}
		return new Response('Image introuvable', { status: 404 });
	},
};
