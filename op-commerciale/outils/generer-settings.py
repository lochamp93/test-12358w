# Génère op-commerciale/settings/settings.json (6 opérations identiques).
# Utilisation : python3 op-commerciale/outils/generer-settings.py
import json
import os

NB_OPS = 6

S = []


def opts(pairs):
    return [{"value": v, "label": l} for v, l in pairs]


def add(**kw):
    kw.setdefault("description", "")
    S.append(kw)


def op_visible(n):
    # Visible quand l'opération n est celle qu'on modifie (et qu'elle existe)
    return [
        {"id": "editOp", "value": str(n)},
        {"id": "opCount", "value": [str(k) for k in range(n, NB_OPS + 1)]},
    ]


def cond(n, *extra):
    return {"all": op_visible(n) + list(extra)}


ANY_OP = {"id": "editOp", "value": [str(k) for k in range(1, NB_OPS + 1)]}

# ---------- Streamer.bot (toujours la première section) ----------
add(id="address", label="Adresse Streamer.bot", type="text", defaultValue="127.0.0.1", group="Streamer.bot")
add(id="port", label="Port Streamer.bot", type="number", defaultValue=8080, min=1, max=65535, group="Streamer.bot")
add(id="importString", label="Code d’import", type="import-string", group="Streamer.bot")
add(id="actionName", label="Nom de l’action", type="sb-actions", defaultValue="Op commerciale | Gérer", group="Streamer.bot")

# ---------- Liste des opérations ----------
add(id="editOp", label="Opération à modifier",
    description="Les opérations en cours apparaissent dans le dock",
    type="select",
    options=opts([(str(k), f"Opération {k}") for k in range(1, NB_OPS + 1)] + [("new", "+ Nouvelle opération")]),
    defaultValue="1", previewOnly=True, group="Opérations")
add(id="opCount", label="Nombre d’opérations", type="select",
    options=opts([(str(k), str(k)) for k in range(0, NB_OPS + 1)]),
    defaultValue="1", hidden=True, group="Opérations")

# ---------- Une opération ----------
for n in range(1, NB_OPS + 1):
    p = f"op{n}"
    add(id=f"{p}Name", label="Marque", type="text", defaultValue="Marque" if n == 1 else "",
        placeholder="Nom de la marque", group="Opération", showIf=cond(n))
    add(id=f"{p}Logo", label="Logo", description="Lien de l’image (https://…)", type="text", defaultValue="",
        placeholder="https://…", group="Opération", showIf=cond(n))
    add(id=f"{p}Color", label="Couleur", description="Couleur de la marque : code, logo par défaut, Discord",
        type="color", defaultValue="#0a84ff", group="Opération", showIf=cond(n))
    add(id=f"{p}Mention", label="Mention", type="select",
        options=opts([("collab", "Collaboration commerciale"), ("pub", "Publicité"), ("gift", "Produit offert"), ("custom", "Autre")]),
        defaultValue="collab", group="Opération", showIf=cond(n))
    add(id=f"{p}MentionText", label="Texte de la mention", type="text", defaultValue="", placeholder="Texte",
        group="Opération", showIf=cond(n, {"id": f"{p}Mention", "value": "custom"}))
    add(id=f"{p}Type", label="Type", type="select",
        options=opts([("once", "Ponctuelle"), ("long", "Long terme")]),
        defaultValue="once", group="Opération", showIf=cond(n))
    add(id=f"{p}Date", label="Date du live", description="JJ/MM/AAAA. Vide : toujours proposée dans le dock",
        type="text", defaultValue="", placeholder="JJ/MM/AAAA", group="Opération",
        showIf=cond(n, {"id": f"{p}Type", "value": "once"}))
    add(id=f"{p}Start", label="Début", description="JJ/MM/AAAA", type="text", defaultValue="", placeholder="JJ/MM/AAAA",
        group="Opération", showIf=cond(n, {"id": f"{p}Type", "value": "long"}))
    add(id=f"{p}End", label="Fin", description="JJ/MM/AAAA", type="text", defaultValue="", placeholder="JJ/MM/AAAA",
        group="Opération", showIf=cond(n, {"id": f"{p}Type", "value": "long"}))
    add(id=f"{p}Count", label="Intégrations prévues", type="number", defaultValue=4, min=1, max=50,
        group="Opération", showIf=cond(n, {"id": f"{p}Type", "value": "long"}))
    add(id=f"{p}Code", label="Code promo", type="text", defaultValue="CODE10" if n == 1 else "", placeholder="Texte",
        group="Opération", showIf=cond(n))
    add(id=f"{p}Offer", label="Avantage", type="text", defaultValue="-10 % sur ta commande" if n == 1 else "",
        placeholder="Texte", group="Opération", showIf=cond(n))
    add(id=f"{p}Link", label="Lien", description="Lien de l’offre, aussi utilisé pour le QR code", type="text",
        defaultValue="", placeholder="https://…", group="Opération", showIf=cond(n))
    add(id=f"{p}Qr", label="QR code", description="Affiché dans les styles Carte, Vertical et Bandeau", type="checkbox",
        defaultValue=True, group="Opération", showIf=cond(n))
    add(id=f"{p}Banner", label="Bannière Discord", description="Grande image de l’annonce (https://…)", type="text",
        defaultValue="", placeholder="https://…", group="Opération", showIf=cond(n))

add(id="previewOp", label="Prévisualiser", type="button", callFunction="PreviewCard", group="Opération", showIf=ANY_OP)

# ---------- Brief de l'opération ----------
for n in range(1, NB_OPS + 1):
    add(id=f"op{n}Brief", label="Brief",
        description="Collez la réponse de votre IA, ou écrivez les sections à la main",
        type="textarea", rows=10, defaultValue="",
        placeholder="# À mentionner\n- Point à dire en live\n\n# À éviter\n- Sujet à ne pas aborder\n\n# Livrables\n- TikTok, 45 s | Consignes | avant le 15/12",
        group="Brief", showIf=cond(n))
add(id="copyPrompt", label="Prompt pour l’IA",
    description="À coller dans votre IA avec le brief de la marque",
    type="actions", group="Brief", showIf=ANY_OP,
    buttons=[{"icon": "copy", "title": "Copier le prompt", "copyFile": "prompt.txt",
              "copiedText": "Prompt copié : collez-le dans votre IA avec le brief de la marque, puis collez sa réponse dans Brief."}])
add(id="previewBrief", label="Prévisualiser", type="button", callFunction="PreviewBrief", group="Brief", showIf=ANY_OP)

add(id="deleteOp", label="Supprimer cette opération", type="button", callFunction="DeleteOp",
    confirm=True, danger=True, bare=True, group="Gérer l’opération", showIf=ANY_OP)

# ---------- Affichage (commun à toutes les opérations) ----------
add(id="layout", label="Style", type="select",
    options=opts([("minimal", "Minimaliste"), ("card", "Carte"), ("vertical", "Vertical"), ("banner", "Bandeau")]),
    defaultValue="card", group="Affichage")
add(id="theme", label="Couleurs", type="select", options=opts([("light", "Clair"), ("dark", "Sombre")]),
    defaultValue="light", group="Affichage")
add(id="trigger", label="Carte promo",
    description="La mention reste affichée pendant tout le segment",
    type="select",
    options=opts([("permanent", "Toujours affichée"), ("interval", "Toutes les X minutes"), ("command", "Sur commande")]),
    defaultValue="interval", group="Affichage")
add(id="interval", label="Intervalle", description="En minutes", type="number", defaultValue=10, min=1, max=120,
    group="Affichage", showIf={"id": "trigger", "value": "interval"})
add(id="duration", label="Durée d’affichage", description="En secondes", type="number", defaultValue=30, min=5,
    max=600, group="Affichage", showIf={"id": "trigger", "value": ["interval", "command"]})
add(id="animIn", label="Animation", type="select",
    options=opts([("slide", "Glissement"), ("fade", "Fondu"), ("zoom", "Zoom"), ("none", "Aucune")]),
    defaultValue="slide", group="Affichage")
add(id="font", label="Police", type="font", defaultValue="", group="Affichage")
add(id="scale", label="Taille", description="En pourcentage", type="number", defaultValue=100, min=50, max=300, step=5,
    group="Affichage")
add(id="previewCard", label="Prévisualiser", type="button", callFunction="PreviewCard", group="Affichage")
add(id="previewMention", label="Prévisualiser la mention seule", type="button", callFunction="PreviewMention",
    link=True, group="Affichage")

# ---------- Chat ----------
add(id="chatCommand", label="Commande", description="Vide : pas de commande", type="text", defaultValue="!code",
    group="Chat")
add(id="chatReply", label="Réponse",
    description="Variables : {marque}, {code}, {avantage}, {lien}, {mention}",
    type="text", defaultValue="{marque} : {avantage} avec le code {code} {lien}", group="Chat",
    showIf={"id": "chatCommand", "notValue": ""})
add(id="chatCooldown", label="Délai entre deux réponses", description="En secondes", type="number", defaultValue=30,
    min=0, max=600, group="Chat", showIf={"id": "chatCommand", "notValue": ""})
add(id="announce", label="Annonce automatique", type="select",
    options=opts([("off", "Désactivée"), ("start", "Au lancement du segment"), ("interval", "Au lancement, puis toutes les X minutes")]),
    defaultValue="start", group="Chat")
add(id="announceInterval", label="Intervalle des annonces", description="En minutes", type="number", defaultValue=15,
    min=2, max=120, group="Chat", showIf={"id": "announce", "value": "interval"})
add(id="announceText", label="Texte de l’annonce", description="Mêmes variables que la réponse", type="text",
    defaultValue="{mention} avec {marque} : {avantage} avec le code {code} {lien}", group="Chat",
    showIf={"id": "announce", "notValue": "off"})
add(id="chatTwitch", label="Twitch", type="checkbox", defaultValue=True, group="Chat")
add(id="chatYoutube", label="YouTube", type="checkbox", defaultValue=False, group="Chat")
add(id="previewChat", label="Prévisualiser", type="button", callFunction="PreviewChat", group="Chat")

# ---------- Discord ----------
add(id="webhook", label="Webhook des annonces", description="Salon public : annonce de l’opération",
    type="password", defaultValue="", placeholder="https://discord.com/api/webhooks/…", group="Discord")
add(id="discordText", label="Message", description="Variables : {marque}, {code}, {avantage}, {lien}, {mention}", type="text",
    defaultValue="{marque} est en live avec nous : {avantage} avec le code {code}", group="Discord")
add(id="webhookRegie", label="Webhook de la régie", description="Salon privé des modos : reçoit le brief",
    type="password", defaultValue="", placeholder="https://discord.com/api/webhooks/…", group="Discord")
add(id="previewDiscord", label="Prévisualiser l’annonce", type="button", callFunction="PreviewDiscord", group="Discord")
add(id="previewRegie", label="Prévisualiser le message de la régie", type="button", callFunction="PreviewRegie",
    group="Discord")
add(id="testDiscord", label="Envoyer un test d’annonce", type="button", callFunction="TestDiscord", link=True,
    group="Discord")
add(id="testRegie", label="Envoyer un test à la régie", type="button", callFunction="TestRegie", link=True,
    group="Discord")

# ---------- Calendrier (jamais dans l'URL) ----------
add(id="calDate", label="Date et heure du live", description="JJ/MM/AAAA HH:MM", type="text", defaultValue="",
    placeholder="JJ/MM/AAAA HH:MM", previewOnly=True, group="Calendrier")
add(id="calDuration", label="Durée", description="En minutes", type="number", defaultValue=60, min=5, max=720,
    previewOnly=True, group="Calendrier")
add(id="calIcs", label="Télécharger l’événement (.ics)", type="button", callFunction="DownloadIcs", group="Calendrier")
add(id="calGoogle", label="Ajouter à Google Agenda", type="button", callFunction="OpenGoogleCalendar",
    group="Calendrier")

data = {
    "title": "Op commerciale",
    "design": "apple",
    "showLogo": False,
    "showNuttyLink": False,
    "dock": True,
    "importAction": "../streamerbot/import.txt",
    "checkerPreview": True,
    "livePreview": True,
    "demo": True,
    "compactURL": True,
    "settings": S,
}

ici = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(ici, "..", "settings", "settings.json"), "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent="\t")
print(f"settings.json écrit ({len(S)} réglages)")
