import type { Texts } from "../../core/lib/language.ts";

/** The texts of Einstellungen and KI-Einstellungen. */
const DE = {
  title: "Einstellungen",
  intro:
    "Schalter wirken sofort. Ein Text wird gespeichert, wenn du das Feld verlässt oder Enter drückst.",
  loading: "Einstellungen werden geladen…",
  failed: "Die Einstellungen konnten nicht geladen werden.",
  reload: "Neu laden",
  welcome: "Willkommen bei OrgMe! Trag deinen Namen ein, um loszulegen.",
  saving: "Speichert…",
  saved: "Gespeichert",
  general: "Allgemein",
  meName: "Dein Name (@me)",
  meNameHint: "So erscheinst du, wenn du dir selbst Aufgaben zuweist.",
  meNameExample: "z. B. Alex",
  dataDir: "Datenverzeichnis",
  dataDirHint:
    "Hier liegen das Journal, der Index und ein Ordner für jedes Subsystem. Ein anderer Ort: ORGME_DATADIR setzen, oder den Server mit --data-dir starten. Sonst ist es ~/Documents/OrgMe.",
  ai: "KI-Assistent",
  asks: "OrgMe fragt {receiver}, Modell {model}.",
  openAi: "KI-Einstellungen öffnen",
  thinking: "Erweitertes Denken",
  thinkingHint:
    "Das Modell denkt vor der Antwort nach. Nur für Denkmodelle aktivieren (DeepSeek-R1, QwQ, Claude…): Ein anderes Modell kann die Anfrage ablehnen.",
  classify: "Eingaben mit KI einordnen",
  classifyHint:
    "Neue Einträge ohne Kennzeichen (event:, todo:, [ ], !Frist) gehen an {receiver}. Die KI erkennt Termin, Aufgabe oder Notiz und setzt Tag, Uhrzeit oder Frist. Antwortet sie nicht in 8 Sekunden, gelten die festen Regeln.",
  tools: "Werkzeuge von {name}",
  toolsHint:
    "Der Assistent und /mcp dürfen {name} lesen und ändern. Daten von {name} gehen an {receiver}. Was ins Internet geht, läuft erst nach deiner Bestätigung.",
  anyAi: "die KI, die sie nutzt",
  model: "Modell",
  modelHint: "Gilt für jede App, die denselben Anbieter im KI-Dienst nutzt.",
  loadModelsFrom: "Modelle von {host} laden",
  loadModels: "Modelle neu laden",
  modelsLoading: "Modelle werden geladen…",
  modelsFailed:
    "Die Modelle konnten nicht geladen werden. Läuft der Anbieter, und stimmt der Schlüssel in den KI-Einstellungen?",
  noModel: "Der Anbieter hat kein Modell.",
  modelNotSaved:
    "Das Modell wurde nicht gespeichert. Bitte noch einmal wählen.",
  mcp: "MCP-Server",
  mcpIntro:
    "Verbinde andere Programme über das Model Context Protocol. Der Assistent bekommt nur die Server, die hier eingeschaltet sind.",
  allowedPath: "Erlaubter Pfad",
  notStoredYet: "Noch nicht gespeichert: Bitte alle Felder ausfüllen.",
  ownServers: "Eigene Server",
  addServer: "Eigenen MCP-Server hinzufügen",
  serverOn: "{name} einschalten",
  newServer: "Neuer Server",
  serverName: "Servername",
  transport: "Verbindung",
  command: "Befehl",
  args: "Argumente, durch Leerzeichen getrennt",
  url: "URL",
  removeServer: "{name} entfernen",
  syntax: "Erfassungssyntax",
  aiTitle: "KI-Einstellungen",
  back: "Einstellungen",
  checking: "Wird geprüft…",
  notReached: "Der KI-Dienst ist noch nicht erreichbar.",
  checkAgain: "Erneut prüfen",
};

export type SettingsText = keyof typeof DE;

export const SETTINGS_TEXTS: Texts<SettingsText> = {
  de: DE,
  en: {
    title: "Settings",
    intro:
      "A switch works at once. A text is stored when you leave the field or press Enter.",
    loading: "Loading the settings…",
    failed: "The settings did not load.",
    reload: "Load again",
    welcome: "Welcome to OrgMe! Enter your name to start.",
    saving: "Saving…",
    saved: "Saved",
    general: "General",
    meName: "Your name (@me)",
    meNameHint: "This is how you appear when you assign a task to yourself.",
    meNameExample: "for example Alex",
    dataDir: "Data folder",
    dataDirHint:
      "The journal, the index, and one folder for each subsystem are here. For another place, set ORGME_DATADIR or start the server with --data-dir. Without them it is ~/Documents/OrgMe.",
    ai: "AI assistant",
    asks: "OrgMe asks {receiver}, model {model}.",
    openAi: "Open the AI settings",
    thinking: "Extended thinking",
    thinkingHint:
      "The model thinks before it answers. Turn this on only for a thinking model (DeepSeek-R1, QwQ, Claude…): another model can refuse the request.",
    classify: "Sort new entries with AI",
    classifyHint:
      "New entries without a marker (event:, todo:, [ ], !deadline) go to {receiver}. The AI finds an event, a task, or a note, and sets the day, the time, or the deadline. If it does not answer in 8 seconds, the fixed rules apply.",
    tools: "Tools of {name}",
    toolsHint:
      "The assistant and /mcp may read and change {name}. Data of {name} goes to {receiver}. Anything that goes to the internet runs only after you confirm it.",
    anyAi: "the AI that uses them",
    model: "Model",
    modelHint:
      "Applies to each app that uses the same provider in the AI service.",
    loadModelsFrom: "Load the models of {host}",
    loadModels: "Load the models again",
    modelsLoading: "Loading the models…",
    modelsFailed:
      "The models did not load. Is the provider running, and is the key in the AI settings right?",
    noModel: "The provider has no model.",
    modelNotSaved: "The model was not stored. Please choose it again.",
    mcp: "MCP servers",
    mcpIntro:
      "Connect other programs through the Model Context Protocol. The assistant gets only the servers that are on here.",
    allowedPath: "Allowed path",
    notStoredYet: "Not stored yet: please fill in all fields.",
    ownServers: "Own servers",
    addServer: "Add your own MCP server",
    serverOn: "Turn on {name}",
    newServer: "New server",
    serverName: "Server name",
    transport: "Connection",
    command: "Command",
    args: "Arguments, separated by spaces",
    url: "URL",
    removeServer: "Remove {name}",
    syntax: "Capture syntax",
    aiTitle: "AI settings",
    back: "Settings",
    checking: "Checking…",
    notReached: "The AI service still does not answer.",
    checkAgain: "Check again",
  },
};
