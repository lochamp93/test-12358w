# Génère op-commerciale/streamerbot/import.txt (code d'import Streamer.bot) depuis op-commerciale.cs
# Utilisation : python3 op-commerciale/outils/generer-import.py
import base64, gzip, json, os, uuid

ici = os.path.dirname(os.path.abspath(__file__))
source = open(os.path.join(ici, "..", "streamerbot", "op-commerciale.cs"), encoding="utf-8").read()

# Identifiants fixes : réimporter remplace l'action au lieu d'en créer une seconde
ACTION_ID = "3355de72-8a2e-42a7-b003-c7e93a57ad47"
SUB_ID = "79b08d63-aab9-488b-8893-54e732481beb"

export = {
    "meta": {"name": "Op commerciale", "author": "lochamp93", "version": "1.0.0",
             "description": "Op commerciale : segments, carte promo, chat et publications Discord",
             "autoRunAction": None, "minimumVersion": None},
    "data": {
        "actions": [{
            "id": ACTION_ID, "queue": "00000000-0000-0000-0000-000000000000", "enabled": True,
            "excludeFromHistory": True, "excludeFromPending": True,
            "name": "Op commerciale | Gérer", "group": "lochamp | Widgets",
            "alwaysRun": False, "randomAction": False, "concurrent": True, "triggers": [],
            "subActions": [{
                "name": None, "description": None,
                "references": ["..\\..\\..\\..\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\mscorlib.dll"],
                "byteCode": base64.b64encode(source.encode("utf-8")).decode("ascii"),
                "precompile": False, "delayStart": False, "saveResultToVariable": False, "saveToVariable": None,
                "id": SUB_ID, "weight": 0.0, "type": 99999, "parentId": None, "enabled": True, "index": 0
            }],
            "collapsedGroups": []
        }],
        "queues": [], "commands": [], "websocketServers": [], "websocketClients": [], "timers": []
    },
    "version": 24, "exportedFrom": "1.0.5", "minimumVersion": "1.0.0-alpha.1"
}
data = b"SBAE" + gzip.compress(json.dumps(export, separators=(",", ":")).encode("utf-8"))
open(os.path.join(ici, "..", "streamerbot", "import.txt"), "w").write(base64.b64encode(data).decode("ascii"))
print("import.txt écrit")
