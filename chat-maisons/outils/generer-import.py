# Génère chat-maisons/streamerbot/import.txt (code d'import Streamer.bot) depuis maisons.cs
# Utilisation : python3 chat-maisons/outils/generer-import.py
import base64, gzip, json, os

ici = os.path.dirname(os.path.abspath(__file__))
dossier = os.path.join(ici, "..", "streamerbot")
source = open(os.path.join(dossier, "maisons.cs"), encoding="utf-8").read()

# Identifiants fixes : réimporter remplace l'action au lieu d'en créer une seconde
ACTION_ID = "3f6a1c58-92d4-4b7e-8c05-d1e7a94b6f20"
SUB_ID = "b80e27d3-5c1f-4964-a3f8-27c9e05d418a"

export = {
    "meta": {"name": "Maisons", "author": "lochamp93", "version": "1.0.0",
             "description": "Action des widgets Chat des maisons et Sabliers",
             "autoRunAction": None, "minimumVersion": None},
    "data": {
        "actions": [{
            "id": ACTION_ID, "queue": "00000000-0000-0000-0000-000000000000", "enabled": True,
            "excludeFromHistory": False, "excludeFromPending": False,
            "name": "Maisons | Gérer", "group": "lochamp | Widgets",
            "alwaysRun": False, "randomAction": False, "concurrent": False, "triggers": [],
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
open(os.path.join(dossier, "import.txt"), "w").write(base64.b64encode(data).decode("ascii"))
print("import.txt écrit")
