// Sabliers : dock OBS
// Donner ou retirer des points, récompenser un viewer d'après son message, corriger les maisons.
// Tout passe par l'action Streamer.bot « Maisons | Gérer ».

const $ = (id) => document.getElementById(id);
const CONNECTION_KEY = 'sabliers-dock-connection';
const MAX_CHATTERS = 20;

let ws = null;
let link = null, linkKey = '';
let connected = false, actionFound = false;
let state = Maisons.empty();
const chatters = new Map(); // login → dernier message
let studentsKey = '';
let oldSince = 0; // données d'une ancienne action vues depuis

function Toast(text) {
	const t = $('toast');
	t.textContent = text;
	t.classList.add('show');
	clearTimeout(Toast.t);
	Toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

function El(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text !== undefined) e.textContent = text;
	return e;
}

function Button(text, cls, title, onClick) {
	const b = El('button', cls, text);
	b.type = 'button';
	if (title) { b.title = title; b.setAttribute('aria-label', title); }
	b.addEventListener('click', onClick);
	return b;
}

function Crest(house) {
	if (!house) return El('span', 'none');
	const img = El('img', 'crest');
	img.alt = '';
	img.src = Maisons.crest(house);
	return img;
}

// Second clic demandé dans les 3 secondes (pas de boîte de dialogue : elle bloque les docks OBS)
function Confirm(button, action, html) {
	const original = button.innerHTML;
	const back = () => { clearTimeout(button._t); button.classList.remove('confirming'); button.innerHTML = original; };
	button.addEventListener('click', () => {
		if (button.classList.contains('confirming')) { back(); action(); return; }
		button.classList.add('confirming');
		button.innerHTML = html || 'Confirmer';
		button._t = setTimeout(back, 3000);
	});
}

function HouseSelect(select, value) {
	Maisons.IDS.forEach(id => { const o = El('option', '', Maisons.NAMES[id]); o.value = id; select.appendChild(o); });
	if (value) select.value = value;
	return select;
}

const Signed = (n) => (n > 0 ? '+' : '−') + Math.abs(n).toLocaleString('fr-FR');

/////////////
// ACTIONS //
/////////////

function Send(args) {
	if (!connected || !actionFound) { Toast('Streamer.bot n’est pas prêt'); return; }
	link.send(args).then(r => {
		if (!r || (r.status && r.status !== 'ok')) Toast('Streamer.bot n’a pas répondu');
		setTimeout(link.refresh, 700); // filet de sécurité si l'événement de mise à jour n'arrive pas
	});
}

const Give = (house, amount, name) => Send({ mode: 'points', house, amount: String(amount), by: 'Dock', name: name || '' });

///////////////
// AFFICHAGE //
///////////////

function BuildHouses() {
	Maisons.IDS.forEach(id => {
		const row = El('div', 'house');
		row.dataset.house = id;
		const steps = El('div', 'steps');
		[-10, -5, 5, 10].forEach(n => steps.appendChild(Button(Signed(n), '', `${Signed(n)} pour ${Maisons.NAMES[id]}`, () => Give(id, n))));
		row.append(Crest(id), El('span', 'name', Maisons.NAMES[id]), El('span', 'points', '0'), steps);
		$('houses').appendChild(row);

		const b = Button('', 'crest-button', `Donner ce montant à ${Maisons.NAMES[id]}`, () => {
			const n = Math.trunc(Number($('freeAmount').value));
			if (!n) { Toast('Saisissez un montant, négatif pour retirer'); return; }
			Give(id, n);
		});
		b.appendChild(Crest(id));
		$('freeButtons').appendChild(b);
	});
}

function RenderStatus() {
	$('status').className = 'status ' + (connected ? 'on' : 'off');
	$('panelDisconnected').hidden = connected;
	$('sbTarget').textContent = `${ws.values.address}:${ws.values.port}`;
	$('panelMissingAction').hidden = !connected || actionFound;
	// Laisse 5 secondes à l'action pour inscrire sa version avant d'afficher l'alerte
	const old = connected && actionFound && state.updated > 0 && state.api < Maisons.API;
	if (!old) oldSince = 0;
	else if (!oldSince) { oldSince = Date.now(); setTimeout(RenderStatus, 5100); }
	$('panelOldAction').hidden = !old || Date.now() - oldSince < 5000;
	$('missingActionName').textContent = ws.values.actionName;
	$('main').classList.toggle('disabled', !(connected && actionFound));
}

function RenderPoints() {
	document.querySelectorAll('#houses .house').forEach(row => { row.querySelector('.points').textContent = state.points[row.dataset.house].toLocaleString('fr-FR'); });
	const h = state.history[0];
	$('undoButton').disabled = !h;
	$('lastAction').textContent = h ? `${Signed(Number(h.delta))} ${Maisons.NAMES[h.house]}${h.name ? `, ${h.name}` : ''}${h.by && h.by !== 'Dock' ? ` (par ${h.by})` : ''}` : 'Aucun point donné';
}

function RenderChatters() {
	const list = $('chatters');
	list.innerHTML = '';
	Array.from(chatters.values()).reverse().forEach(m => {
		const house = Maisons.houseOf(state, m.userId, m.login);
		const row = El('div', 'viewer');
		const info = El('div', 'info');
		const text = El('div', 'text', m.text);
		text.title = m.text;
		info.append(El('div', 'who', m.name), text);
		row.append(Crest(house), info);
		if (house) {
			const quick = El('div', 'quick');
			[-5, 5, 10].forEach(n => quick.appendChild(Button(Signed(n), '', `${Signed(n)} pour ${Maisons.NAMES[house]}, ${m.name}`, () => Give(house, n, m.name))));
			row.appendChild(quick);
		}
		list.appendChild(row);
	});
	$('noChatter').hidden = chatters.size > 0;
}

function RenderStudents(force) {
	const key = JSON.stringify(state.students) + $('search').value;
	if (!force && key === studentsKey) return; // pas de reconstruction sous la souris
	studentsKey = key;
	const all = Object.entries(state.students).filter(([, s]) => Maisons.NAMES[s.house]);
	$('studentCount').textContent = `${all.length} élève${all.length > 1 ? 's' : ''}`;
	$('clearStudents').hidden = !all.length;
	$('search').hidden = all.length < 8 && !$('search').value;
	const filter = $('search').value.trim().toLowerCase();
	const list = $('students');
	list.innerHTML = '';
	all.filter(([, s]) => !filter || `${s.name} ${s.login} ${Maisons.NAMES[s.house]}`.toLowerCase().includes(filter))
		.sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 200)
		.forEach(([id, s]) => {
			const userId = id.startsWith('login:') ? '' : id;
			const row = El('div', 'viewer');
			const info = El('div', 'info');
			info.appendChild(El('div', 'who', s.name || s.login));
			const actions = El('div', 'student-actions');
			const select = HouseSelect(El('select'), s.house);
			select.setAttribute('aria-label', `Maison de ${s.name}`);
			select.addEventListener('change', () => Send({ mode: 'assign', userId, login: s.login, name: s.name, house: select.value }));
			const trash = El('button', 'row-icon trash');
			trash.type = 'button';
			trash.title = 'Retirer sa maison (deux clics)';
			trash.innerHTML = UIIcon('trash');
			Confirm(trash, () => Send({ mode: 'remove', userId, login: s.login }), trash.innerHTML);
			actions.append(select, trash);
			row.append(Crest(s.house), info, actions);
			list.appendChild(row);
		});
}

function Render() {
	RenderStatus();
	RenderPoints();
	RenderChatters();
	RenderStudents();
}

//////////////////
// STREAMER.BOT //
//////////////////

async function CheckAction() {
	if (!connected) return;
	try {
		const r = await link.client.getActions();
		const wanted = ws.values.actionName.trim().toLowerCase();
		actionFound = (r.actions || []).some(a => String(a.name).trim().toLowerCase() === wanted);
	} catch (e) { actionFound = false; }
	RenderStatus();
}

function Connect() {
	const { address, port } = ws.values;
	const key = `${address}:${port}`;
	if (link && key === linkKey) return;
	if (link) link.close();
	linkKey = key;
	connected = false;
	link = Maisons.connect({
		host: address, port, getAction: () => ws.values.actionName,
		onState: (s) => { state = s; Render(); },
		onStatus: (on) => {
			connected = on;
			if (on) {
				try { localStorage.setItem(CONNECTION_KEY, JSON.stringify({ address, port })); } catch (e) { }
				CheckAction();
			}
			RenderStatus();
		},
		onChat: (m) => {
			if (!m.login || m.text.trim().startsWith('!')) return;
			chatters.delete(m.login);
			chatters.set(m.login, m);
			while (chatters.size > MAX_CHATTERS) chatters.delete(chatters.keys().next().value);
			// La liste ne bouge pas pendant qu'on vise un bouton
			if (!$('chatters').matches(':hover')) RenderChatters();
		},
		on: { 'Application.ActionAdded': CheckAction, 'Application.ActionUpdated': CheckAction, 'Application.ActionDeleted': CheckAction }
	});
}

function Bind() {
	Segmented.create($('tabs'), {
		options: [{ value: 'points', label: 'Points' }, { value: 'students', label: 'Élèves' }], value: 'points',
		onChange: (v) => { $('tabPoints').hidden = v !== 'points'; $('tabStudents').hidden = v !== 'students'; }
	});
	$('undoButton').innerHTML = UIIcon('arrow.uturn.backward');
	$('undoButton').addEventListener('click', () => Send({ mode: 'undo' }));
	Confirm($('resetButton'), () => Send({ mode: 'resetPoints' }));
	Confirm($('clearStudents'), () => Send({ mode: 'resetStudents' }));
	HouseSelect($('addHouse'));
	const add = () => {
		const name = $('addName').value.trim().replace(/^@/, '');
		if (!name) return;
		const known = chatters.get(name.toLowerCase());
		Send({ mode: 'assign', login: name.toLowerCase(), name: known ? known.name : name, userId: known ? known.userId : '', house: $('addHouse').value });
		$('addName').value = '';
	};
	$('addButton').addEventListener('click', add);
	$('addName').addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
	$('search').addEventListener('input', () => RenderStudents());
	$('chatters').addEventListener('mouseleave', RenderChatters);
	$('recheckButton').addEventListener('click', CheckAction);
	$('sbConnectButton').addEventListener('click', () => {
		ws.values.address = $('sbAddressInput').value.trim() || '127.0.0.1';
		ws.values.port = Number($('sbPortInput').value) || 8080;
		Connect();
		RenderStatus();
	});
}

(async function Init() {
	try {
		ws = await WidgetSettings.load('dock.json');
	} catch (e) {
		console.error('[Sabliers] Réglages du dock illisibles :', e);
		return;
	}
	// Connexion : paramètres de l'URL, sinon dernière connexion réussie
	const params = new URL(location.href).searchParams;
	try {
		const saved = JSON.parse(localStorage.getItem(CONNECTION_KEY) || 'null');
		if (saved && !params.has('address') && saved.address) ws.values.address = saved.address;
		if (saved && !params.has('port') && saved.port) ws.values.port = Number(saved.port);
	} catch (e) { }
	$('sbAddressInput').value = ws.values.address;
	$('sbPortInput').value = ws.values.port;
	BuildHouses();
	Bind();
	Render();
	Connect();
})();
