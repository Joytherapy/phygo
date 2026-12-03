// PHYGO Workspace — UI string dictionary, kept as its own file rather than
// appended into the existing 320KB lib/i18n/uiStrings.ts (a single hand-edited
// file shared by the entire dashboard). Same AppLang type, same 4 languages,
// same LanguageContext — just isolated so Workspace ships without touching a
// large shared file it doesn't need to.
'use client'

import { useLanguage } from '@/contexts/LanguageContext'
import type { AppLang } from '@/lib/i18n/uiStrings'

interface WorkspaceDict {
  nav: {
    workspace: string
    home: string
    starred: string
    trash: string
  }
  home: {
    title: string
    subtitle: string
    continueReading: string
    recent: string
    starredSection: string
    quickActions: string
    newFolder: string
    newNotebook: string
    importPdf: string
    empty: string
  }
  folder: {
    root: string
    empty: string
    documents: string
    notebooks: string
    folders: string
  }
  item: {
    rename: string
    move: string
    star: string
    unstar: string
    color: string
    delete: string
    restore: string
    deleteForever: string
    tags: string
    open: string
    pages: string
    lastOpened: string
  }
  dialog: {
    newFolderTitle: string
    newFolderPlaceholder: string
    newNotebookTitle: string
    moreOptions: string
    newNotebookPlaceholder: string
    renameTitle: string
    moveTitle: string
    moveToRoot: string
    confirmDeleteTitle: string
    confirmDeleteBody: string
    cancel: string
    create: string
    save: string
    move: string
    delete: string
  }
  import: {
    button: string
    uploading: string
    processing: string
    converting: string // shown for Word/PowerPoint/EPUB/image imports while the server-side PDF conversion runs
    failed: string
    unsupportedType: string
    sofficeMissing: string // shown when a Word/PowerPoint import fails because LibreOffice isn't installed/reachable
    calibreMissing: string // shown when an EPUB import fails because Calibre isn't installed/reachable
  }
  reader: {
    page: string
    of: string
    zoomIn: string
    zoomOut: string
    fitWidth: string
    fitPage: string
    thumbnails: string
    search: string
    searchPlaceholder: string
    noResults: string
    matches: string
    bookmarkPage: string
    bookmarked: string
    focusMode: string
    exportPdf: string
    loadError: string
    retry: string
  }
  annotate: {
    select: string
    pen: string
    line: string
    rectangle: string
    ellipse: string
    highlighter: string
    eraser: string
    eraserSize: string
    pencilOnlyOn: string
    imageCrop: string
    eraserPrecise: string
    eraserWholeStroke: string
    lasso: string
    lassoDelete: string
    lassoDuplicate: string
    lassoCopy: string
    lassoCopied: string
    lassoPaste: string
    lassoPasteHide: string
    penType: string
    lens: string
    lensHint: string
    lensMove: string
    lensBack: string
    lensForward: string
    lensNewLine: string
    lensClose: string
    penFountain: string
    penBall: string
    penBrush: string
    lassoColor: string
    favoriteAdd: string
    favoriteRemove: string
    favoritePen: string
    lassoToText: string
    lassoToTextBusy: string
    lassoToTextFailed: string
    lassoCut: string
    moreColors: string
    customColor: string
    lassoSnap: string
    lassoSnapBusy: string
    lassoSnapFailed: string
    lassoEmpty: string
    imageCropDone: string
    imageRotate: string
    imageDelete: string
    pencilOnlyOff: string
    text: string
    textPlaceholder: string
    shape: string
    insertImage: string
    uploadPhoto: string
    takePhoto: string
    imageOnly: string
    /** Contains the literal token "{max}", replaced with the size limit in MB. */
    fileTooLarge: string
    sessionExpired: string
    color: string
    thickness: string
    undo: string
    redo: string
    clearPage: string
    noBackground: string
    textSize: string
    textSmaller: string
    textBigger: string
    resizeBox: string
  }
  ask: {
    button: string
    title: string
    placeholder: string
    send: string
    thinking: string
    limitReached: string
    close: string
    disclaimer: string
    empty: string
    /** Used when no document is open (dashboard, patient pages, library…). */
    placeholderGeneral: string
    emptyGeneral: string
    genericError: string
    networkError: string
  }
  notebook: {
    newPage: string
    duplicatePage: string
    deletePage: string
    template: string
    templateBlank: string
    templateRuled: string
    templateGrid: string
    templateDotted: string
    templateCornell: string
    cornellHint: string
    cornellCue: string
    cornellNotes: string
    cornellSummary: string
    untitled: string
    format: string
    formatA4: string
    formatLetter: string
    formatSquare: string
    paperColor: string
    pageSettings: string
    deletePageConfirm: string
    lastPage: string
    pages: string
    reorderPage: string
    closePages: string
    onlyBookmarked: string
    pageN: string
    addPage: string
    pageFromPhoto: string
    pageFromPhotoHint: string
    addingPage: string
    addPageFailed: string
  }
  cards: {
    title: string
    left: string
    close: string
    preparing: string
    noneTitle: string
    howTo: string
    doneTitle: string
    nothingDue: string
    reviewAll: string
    question: string
    answer: string
    pageN: string
    showAnswer: string
    again: string
    knew: string
    tryFirst: string
    openPage: string
    delete: string
    confirmDelete: string
    makeQuestion: string
    makeAnswer: string
    pickAnswer: string
    cancel: string
    created: string
    createFailed: string
    button: string
    tipTitle: string
    tipStep1: string
    tipStep2: string
    tipStep3: string
    tipOk: string
    tipTry: string
    coachQuestion: string
  }
  audio: {
    title: string
    hint: string
    record: string
    recording: string
    paused: string
    pause: string
    resume: string
    stop: string
    saving: string
    saveFailed: string
    sessionExpired: string
    retry: string
    micDenied: string
    notSupported: string
    recordings: string
    play: string
    delete: string
    confirmDelete: string
    deleteFailed: string
    pageN: string
    position: string
    speed: string
    close: string
    jumpToWriting: string
    marksHint: string
    noMarks: string
    noMarksOtherPage: string
    playFailed: string
  }

  tags: {
    addTag: string
    placeholder: string
  }
  save: {
    saving: string
    saved: string
    offline: string
  }
  search: {
    placeholder: string
    noResults: string
    resultsIn: string
    inNotes: string
    notesHint: string
    pageN: string
  }
  insight: {
    title: string
    comingSoon: string
  }
  studyPanel: {
    explore: string
    title: string
    selectionLabel: string
    loading: string
    empty: string
    error: string
    addToDocument: string
    addedToDocument: string
    saveToWorkspace: string
    savedToWorkspace: string
    removeFromWorkspace: string
    myNote: string
    myNotePlaceholder: string
    noteSaved: string
    close: string
    back: string
    openInPhygo: string
    scientificEvidence: string
    open3dAnatomy: string
    addToConceptMap: string
    testMe: string
    comingSoon: string
    relatedConditions: string
    relatedTests: string
    sections: {
      goals: string
      clinical_tests: string
      red_flags: string
      typical_exercises: string
      outcome_measures: string
      progression_criteria: string
      return_to_activity_criteria: string
      contraindications: string
      anatomy: string
      function: string
      clinical_relevance: string
      procedure: string
      interpretation: string
    }
    systems: {
      cardiopulmonary: string
      oncology: string
      'pelvic-floor': string
      endocrine: string
      urinary: string
      gastrointestinal: string
      immune: string
      hematology: string
    }
  }
  // SELECT TEXT → Copy / Highlight / Add to Notes (PHYGO Student Experience
  // audit PART 9/11/13) — the small action row TextSelectionPopup shows
  // alongside its existing "Explore with PHYGO" button whenever the user
  // selects real PDF text.
  selectionPopup: {
    copy: string
    copied: string
    highlight: string
    addToNotes: string
    addedToNotes: string
  }
}

const it: WorkspaceDict = {
  nav: { workspace: 'Workspace', home: 'Home', starred: 'Preferiti', trash: 'Cestino' },
  home: {
    title: 'Il tuo Workspace',
    subtitle: 'Studia, organizza e costruisci la tua conoscenza.',
    continueReading: 'Riprendi da dove avevi lasciato',
    recent: 'Recenti',
    starredSection: 'Preferiti',
    quickActions: 'Azioni rapide',
    newFolder: 'Nuova cartella',
    newNotebook: 'Nuovo notebook',
    importPdf: 'Importa PDF',
    empty: 'Il tuo Workspace è vuoto — importa un PDF o crea il tuo primo notebook.',
  },
  folder: { root: 'Il mio Workspace', empty: 'Questa cartella è vuota', documents: 'Documenti', notebooks: 'Notebook', folders: 'Cartelle' },
  item: {
    rename: 'Rinomina', move: 'Sposta', star: 'Aggiungi ai preferiti', unstar: 'Rimuovi dai preferiti', color: 'Colore',
    delete: 'Sposta nel cestino', restore: 'Ripristina', deleteForever: 'Elimina definitivamente',
    tags: 'Tag', open: 'Apri', pages: 'pagine', lastOpened: 'Ultimo accesso',
  },
  dialog: {
    newFolderTitle: 'Nuova cartella', newFolderPlaceholder: 'Nome della cartella',
    newNotebookTitle: 'Nuovo notebook', moreOptions: 'Altre opzioni sotto', newNotebookPlaceholder: 'Nome del notebook',
    renameTitle: 'Rinomina', moveTitle: 'Sposta in…', moveToRoot: 'Il mio Workspace (radice)',
    confirmDeleteTitle: 'Spostare nel cestino?', confirmDeleteBody: 'Potrai ripristinarlo in qualsiasi momento dal Cestino.',
    cancel: 'Annulla', create: 'Crea', save: 'Salva', move: 'Sposta', delete: 'Sposta nel cestino',
  },
  import: {
    button: 'Importa documento',
    uploading: 'Caricamento…',
    processing: 'Elaborazione…',
    converting: 'Conversione in PDF… può richiedere qualche secondo in più',
    failed: 'Importazione non riuscita',
    unsupportedType: 'Formati supportati: PDF, Word (.docx), PowerPoint (.pptx), EPUB, immagini (.jpg/.png)',
    sofficeMissing: 'Per importare Word o PowerPoint serve LibreOffice installato sul computer — i PDF, le immagini e gli EPUB funzionano comunque.',
    calibreMissing: 'Per importare EPUB serve Calibre installato sul computer — i PDF, le immagini, Word e PowerPoint funzionano comunque.',
  },
  reader: {
    page: 'Pagina', of: 'di', zoomIn: 'Zoom avanti', zoomOut: 'Zoom indietro', fitWidth: 'Adatta larghezza', fitPage: 'Adatta pagina',
    thumbnails: 'Miniature', search: 'Cerca nel documento', searchPlaceholder: 'Cerca nel testo…', noResults: 'Nessun risultato',
    matches: 'risultati', bookmarkPage: 'Segna pagina', bookmarked: 'Pagina segnata', focusMode: 'Modalità focus', exportPdf: 'Esporta PDF',
    loadError: 'Non è stato possibile aprire questo documento. Controlla la connessione e riprova.', retry: 'Riprova',
  },
  annotate: {
    select: 'Seleziona', pen: 'Penna', line: 'Linea', rectangle: 'Rettangolo', ellipse: 'Cerchio',
    highlighter: 'Evidenziatore', eraser: 'Gomma', eraserSize: 'Dimensione gomma', pencilOnlyOn: 'Solo Apple Pencil scrive: il dito scorre la pagina (tocca per disegnare anche col dito)', pencilOnlyOff: 'Anche il dito disegna (tocca per scrivere solo con la Pencil)', eraserPrecise: 'Gomma precisa: cancella solo dove passi', eraserWholeStroke: 'Gomma a tratto intero: tocchi un tratto e sparisce tutto', lasso: 'Lazo: cerchia la scrittura per spostarla', lassoDelete: 'Elimina selezione', lassoDuplicate: 'Duplica selezione', lassoCopy: 'Copia (poi incolla su qualsiasi pagina)', lassoCopied: 'Copiato', lassoPaste: 'Incolla', lassoPasteHide: 'Nascondi Incolla', penType: 'Tipo di penna', lens: 'Lente di scrittura: scrivi in grande, sulla pagina viene piccolo', lensHint: 'Scrivi qui in grande: va nel riquadro blu sulla pagina', lensMove: 'Trascina per spostare il riquadro', lensBack: 'Indietro', lensForward: 'Avanti', lensNewLine: 'A capo', lensClose: 'Chiudi la lente', penFountain: 'Stilografica (segue la pressione)', penBall: 'Penna a sfera (tratto uniforme)', penBrush: 'Pennarello a pennello (titoli e schemi)',  lassoColor: 'Cambia colore', favoriteAdd: 'Salva questa penna nei preferiti', favoriteRemove: 'Togli questa penna dai preferiti', favoritePen: 'Penna preferita', lassoToText: 'Converti in testo', lassoToTextBusy: 'Sto leggendo la scrittura…', lassoToTextFailed: 'Non sono riuscito a leggere la scrittura. Riprova.', lassoCut: 'Ritaglia questa parte', moreColors: 'Altri colori', customColor: 'Colore personalizzato', lassoSnap: 'Copia come immagine', lassoSnapBusy: 'Copio…', lassoSnapFailed: 'Copia non riuscita. Riprova.', lassoEmpty: 'Niente da selezionare qui', imageCrop: 'Ritaglia', imageCropDone: 'Fine', imageRotate: 'Ruota di 90°', imageDelete: 'Elimina immagine', text: 'Testo', textPlaceholder: 'Scrivi una nota…', shape: 'Forma',
    color: 'Colore', thickness: 'Spessore', undo: 'Annulla', redo: 'Ripeti', clearPage: 'Cancella annotazioni pagina', noBackground: 'Nessuno sfondo', textSize: 'Dimensione testo', textSmaller: 'Riduci testo', textBigger: 'Ingrandisci testo', resizeBox: 'Ridimensiona riquadro',
    insertImage: 'Inserisci immagine', uploadPhoto: 'Carica foto', takePhoto: 'Scatta foto', imageOnly: 'Seleziona un file immagine',
    fileTooLarge: 'File troppo grande (max {max}MB).', sessionExpired: 'Sessione scaduta — accedi di nuovo.',
  },
  notebook: {
    newPage: 'Nuova pagina', duplicatePage: 'Duplica pagina', deletePage: 'Elimina pagina', template: 'Modello',
    templateBlank: 'Bianca', templateRuled: 'A righe', templateGrid: 'A quadretti', templateDotted: 'A puntini', templateCornell: 'Studio (Cornell)', cornellHint: 'Pagina per studiare: a sinistra parole chiave e domande, a destra gli appunti della lezione, in basso il riassunto. Per ripassare copri gli appunti e rispondi alle domande.', cornellCue: 'Parole chiave e domande', cornellNotes: 'Appunti', cornellSummary: 'Riassunto', untitled: 'Notebook senza titolo',
    format: 'Formato', formatA4: 'A4', formatLetter: 'Letter', formatSquare: 'Quadrato', paperColor: 'Colore del foglio',
    pageSettings: 'Impostazioni pagina', deletePageConfirm: 'Eliminare questa pagina?', lastPage: 'Il notebook deve avere almeno una pagina', pages: 'Pagine', reorderPage: 'Tieni premuto e trascina per spostare la pagina', closePages: 'Chiudi pagine', onlyBookmarked: 'Solo pagine con segnalibro', pageN: 'Pagina {n}', addPage: 'Aggiungi pagina', pageFromPhoto: 'Pagina da foto', pageFromPhotoHint: 'La foto riempie una pagina nuova: puoi scriverci sopra.', addingPage: 'Aggiungo la pagina…', addPageFailed: 'Non sono riuscito ad aggiungere la pagina. Riprova.',
  },  cards: {
    title: "Ripassa", left: "{n} da ripassare", close: "Chiudi", preparing: "Preparo le carte…", noneTitle: "Non hai ancora flashcard in questo quaderno", howTo: "Per crearne una: prendi il lazo, cerchia la domanda e tocca «Crea flashcard»; poi cerchia la risposta e tocca «È la risposta». Ogni pagina Studio (Cornell) con domande a sinistra e appunti a destra diventa da sola una flashcard.", doneTitle: "Fatto! Hai ripassato {n} carte.", nothingDue: "Per oggi non hai niente da ripassare.", reviewAll: "Ripassa tutte ({n})", question: "Domanda", answer: "Risposta", pageN: "pag. {n}", showAnswer: "Mostra la risposta", again: "Da ripassare", knew: "Lo sapevo", tryFirst: "Prova a rispondere, poi guarda la risposta.", openPage: "Apri la pagina", delete: "Elimina flashcard", confirmDelete: "Elimina", makeQuestion: "Crea flashcard", makeAnswer: "È la risposta", pickAnswer: "Bene! Ora cerchia la risposta col lazo e tocca «È la risposta».", cancel: "Annulla", created: "Flashcard creata", createFailed: "Flashcard non salvata. Riprova.", button: "Flashcard", tipTitle: "Nuovo: le flashcard", tipStep1: "Prendi il lazo e cerchia una domanda che hai scritto.", tipStep2: "Tocca «Crea flashcard», poi cerchia la risposta e tocca «È la risposta».", tipStep3: "Per ripassare tocca qui «Flashcard».", tipOk: "Ho capito", tipTry: "Prova ora", coachQuestion: "Cerchia col lazo la domanda, poi tocca «Crea flashcard».",
  },
  audio: {
    title: "Registra la lezione", hint: "Registra l'audio mentre scrivi. Poi, riascoltando, tocca i pallini gialli sulla barra: senti cosa si diceva quando hai scritto quella parte.", record: "Inizia a registrare", recording: "Sto registrando", paused: "In pausa", pause: "Pausa", resume: "Riprendi", stop: "Ferma", saving: "Salvo la registrazione…", saveFailed: "Registrazione non salvata. Riprova.", sessionExpired: "Sessione scaduta: accedi di nuovo.", retry: "Riprova", micDenied: "Serve il permesso del microfono: consentilo nelle impostazioni del browser.", notSupported: "Questo dispositivo non può registrare audio qui.", recordings: "Registrazioni", play: "Ascolta", delete: "Elimina registrazione", confirmDelete: "Elimina", deleteFailed: "Non sono riuscito a eliminarla. Riprova.", pageN: "pag. {n}", position: "Posizione", speed: "Velocità", close: "Chiudi", jumpToWriting: "Vai a quando hai scritto", marksHint: "Pallini gialli: i momenti in cui hai scritto su questa pagina. Toccane uno.", noMarks: "Su questa pagina non hai scritto durante questa registrazione.", noMarksOtherPage: "Vai alla pagina dove hai registrato per vedere i momenti in cui hai scritto.", playFailed: "Non riesco a riprodurre la registrazione.",
  },

  tags: { addTag: 'Aggiungi tag', placeholder: 'es. Esame, Anatomia…' },
  save: { saving: 'Salvataggio…', saved: 'Salvato', offline: 'Offline — verrà sincronizzato' },
  search: { placeholder: 'Cerca nel Workspace…', noResults: 'Nessun risultato', resultsIn: 'in', inNotes: 'Nelle note e nei passaggi evidenziati', notesHint: 'Cerca nelle note di testo e nei passaggi evidenziati dei PDF, non nella scrittura a mano.', pageN: 'pagina {n}' },
  insight: { title: 'PHYGO Insight', comingSoon: 'I collegamenti contestuali alla Libreria PHYGO arriveranno qui.' },
  studyPanel: {
    explore: 'Esplora con PHYGO',
    title: 'PHYGO Smart Study Panel',
    selectionLabel: 'Testo selezionato',
    loading: 'Ricerca nella Libreria PHYGO…',
    empty: 'Nessuna corrispondenza trovata nella Libreria PHYGO per questo testo.',
    error: 'Qualcosa è andato storto durante la ricerca.',
    addToDocument: 'Aggiungi al documento',
    addedToDocument: 'Aggiunto al documento',
    saveToWorkspace: 'Salva nel Workspace',
    savedToWorkspace: 'Salvato nel Workspace',
    removeFromWorkspace: 'Rimuovi dal Workspace',
    myNote: 'La mia nota',
    myNotePlaceholder: 'Aggiungi una nota personale…',
    noteSaved: 'Nota salvata',
    close: 'Chiudi',
    back: 'Indietro',
    openInPhygo: 'Apri in PHYGO',
    scientificEvidence: 'Evidenza scientifica',
    open3dAnatomy: 'Apri Anatomia 3D',
    addToConceptMap: 'Aggiungi alla mappa concettuale',
    testMe: 'Mettimi alla prova',
    comingSoon: 'Presto disponibile',
    relatedConditions: 'Patologie correlate',
    relatedTests: 'Test correlati',
    sections: {
      goals: 'Obiettivi',
      clinical_tests: 'Test clinici',
      red_flags: 'Segnali di allarme',
      typical_exercises: 'Esercizi tipici',
      outcome_measures: 'Misure di esito',
      progression_criteria: 'Criteri di progressione',
      return_to_activity_criteria: 'Criteri di ritorno all’attività',
      contraindications: 'Controindicazioni',
      anatomy: 'Anatomia',
      function: 'Funzione',
      clinical_relevance: 'Rilevanza clinica',
      procedure: 'Procedura',
      interpretation: 'Interpretazione',
    },
    systems: {
      cardiopulmonary: 'Cardiopolmonare',
      oncology: 'Oncologia',
      'pelvic-floor': 'Pavimento pelvico',
      endocrine: 'Endocrino',
      urinary: 'Urinario',
      gastrointestinal: 'Gastrointestinale',
      immune: 'Immunitario',
      hematology: 'Ematologia',
    },
  },
  selectionPopup: {
    copy: 'Copia', copied: 'Copiato', highlight: 'Evidenzia', addToNotes: 'Aggiungi alle note', addedToNotes: 'Aggiunto alle note',
  },
  ask: {
    button: 'Chiedi a PHYGO', title: 'Chiedi a PHYGO', placeholder: 'Chiedi qualcosa sul documento…', send: 'Invia',
    thinking: 'PHYGO sta pensando…', limitReached: 'Hai raggiunto il limite di domande per il tuo piano. Riprova più tardi o passa a un piano superiore.',
    close: 'Chiudi', disclaimer: 'Le risposte sono un supporto didattico, non un parere clinico definitivo.', empty: 'Fai la tua prima domanda su questo documento.',
    placeholderGeneral: 'Chiedi qualcosa a PHYGO…', emptyGeneral: 'Chiedi a PHYGO un dubbio clinico, un concetto da ripassare o un esercizio da proporre.',
    genericError: 'Qualcosa è andato storto.', networkError: 'Errore di rete — riprova.',
  },
}

const en: WorkspaceDict = {
  nav: { workspace: 'Workspace', home: 'Home', starred: 'Starred', trash: 'Trash' },
  home: {
    title: 'Your Workspace', subtitle: 'Study, organize and build your knowledge.', continueReading: 'Continue where you left off', recent: 'Recent', starredSection: 'Starred',
    quickActions: 'Quick actions', newFolder: 'New folder', newNotebook: 'New notebook', importPdf: 'Import PDF',
    empty: 'Your Workspace is empty — import a PDF or create your first notebook.',
  },
  folder: { root: 'My Workspace', empty: 'This folder is empty', documents: 'Documents', notebooks: 'Notebooks', folders: 'Folders' },
  item: {
    rename: 'Rename', move: 'Move', star: 'Add to starred', unstar: 'Remove from starred', color: 'Color',
    delete: 'Move to trash', restore: 'Restore', deleteForever: 'Delete forever',
    tags: 'Tags', open: 'Open', pages: 'pages', lastOpened: 'Last opened',
  },
  dialog: {
    newFolderTitle: 'New folder', newFolderPlaceholder: 'Folder name',
    newNotebookTitle: 'New notebook', moreOptions: 'More options below', newNotebookPlaceholder: 'Notebook name',
    renameTitle: 'Rename', moveTitle: 'Move to…', moveToRoot: 'My Workspace (root)',
    confirmDeleteTitle: 'Move to trash?', confirmDeleteBody: 'You can restore it anytime from Trash.',
    cancel: 'Cancel', create: 'Create', save: 'Save', move: 'Move', delete: 'Move to trash',
  },
  import: {
    button: 'Import document',
    uploading: 'Uploading…',
    processing: 'Processing…',
    converting: 'Converting to PDF… this can take a bit longer',
    failed: 'Import failed',
    unsupportedType: 'Supported formats: PDF, Word (.docx), PowerPoint (.pptx), EPUB, images (.jpg/.png)',
    sofficeMissing: 'Importing Word or PowerPoint files needs LibreOffice installed on the computer — PDFs, images and EPUBs still work.',
    calibreMissing: 'Importing EPUB files needs Calibre installed on the computer — PDFs, images, Word and PowerPoint still work.',
  },
  reader: {
    page: 'Page', of: 'of', zoomIn: 'Zoom in', zoomOut: 'Zoom out', fitWidth: 'Fit width', fitPage: 'Fit page',
    thumbnails: 'Thumbnails', search: 'Search document', searchPlaceholder: 'Search text…', noResults: 'No results',
    matches: 'matches', bookmarkPage: 'Bookmark page', bookmarked: 'Page bookmarked', focusMode: 'Focus mode', exportPdf: 'Export PDF',
    loadError: 'This document could not be opened. Check your connection and try again.', retry: 'Retry',
  },
  annotate: {
    select: 'Select', pen: 'Pen', line: 'Line', rectangle: 'Rectangle', ellipse: 'Circle',
    highlighter: 'Highlighter', eraser: 'Eraser', eraserSize: 'Eraser size', pencilOnlyOn: 'Only the pencil draws, a finger scrolls (tap to let a finger draw too)', pencilOnlyOff: 'A finger draws too (tap to draw with the pencil only)', eraserPrecise: 'Precise eraser: erases only where you pass', eraserWholeStroke: 'Stroke eraser: touch a stroke to erase all of it', lasso: 'Lasso: circle writing to move it', lassoDelete: 'Delete selection', lassoDuplicate: 'Duplicate selection', lassoCopy: 'Copy (then paste on any page)', lassoCopied: 'Copied', lassoPaste: 'Paste', lassoPasteHide: 'Hide Paste', penType: 'Pen type', lens: 'Zoom window: write big, it lands small on the page', lensHint: 'Write big here: it goes into the blue box on the page', lensMove: 'Drag to move the box', lensBack: 'Back', lensForward: 'Forward', lensNewLine: 'New line', lensClose: 'Close the zoom window', penFountain: 'Fountain pen (follows pressure)', penBall: 'Ballpoint (even line)', penBrush: 'Brush pen (headings and diagrams)',  lassoColor: 'Change colour', favoriteAdd: 'Save this pen to favourites', favoriteRemove: 'Remove this pen from favourites', favoritePen: 'Favourite pen', lassoToText: 'Convert to text', lassoToTextBusy: 'Reading the handwriting…', lassoToTextFailed: 'Could not read the handwriting. Try again.', lassoCut: 'Cut out this part', moreColors: 'More colours', customColor: 'Custom colour', lassoSnap: 'Copy as image', lassoSnapBusy: 'Copying…', lassoSnapFailed: 'Could not copy. Try again.', lassoEmpty: 'Nothing to select here', imageCrop: 'Crop', imageCropDone: 'Done', imageRotate: 'Rotate 90°', imageDelete: 'Delete image', text: 'Text', textPlaceholder: 'Write a note…', shape: 'Shape',
    color: 'Color', thickness: 'Thickness', undo: 'Undo', redo: 'Redo', clearPage: 'Clear page annotations', noBackground: 'No background', textSize: 'Text size', textSmaller: 'Smaller text', textBigger: 'Bigger text', resizeBox: 'Resize box',
    insertImage: 'Insert image', uploadPhoto: 'Upload photo', takePhoto: 'Take photo', imageOnly: 'Please select an image file',
    fileTooLarge: 'File too large (max {max}MB).', sessionExpired: 'Session expired — please sign in again.',
  },
  notebook: {
    newPage: 'New page', duplicatePage: 'Duplicate page', deletePage: 'Delete page', template: 'Template',
    templateBlank: 'Blank', templateRuled: 'Ruled', templateGrid: 'Grid', templateDotted: 'Dotted', templateCornell: 'Study (Cornell)', cornellHint: 'A page made for studying: key words and questions on the left, lecture notes on the right, a summary at the bottom. To review, cover the notes and answer the questions.', cornellCue: 'Key words & questions', cornellNotes: 'Notes', cornellSummary: 'Summary', untitled: 'Untitled notebook',
    format: 'Format', formatA4: 'A4', formatLetter: 'Letter', formatSquare: 'Square', paperColor: 'Paper color',
    pageSettings: 'Page settings', deletePageConfirm: 'Delete this page?', lastPage: 'A notebook must keep at least one page', pages: 'Pages', reorderPage: 'Press and hold, then drag to move the page', closePages: 'Close pages', onlyBookmarked: 'Bookmarked pages only', pageN: 'Page {n}', addPage: 'Add page', pageFromPhoto: 'Page from a photo', pageFromPhotoHint: 'The photo fills a new page you can write on.', addingPage: 'Adding the page…', addPageFailed: 'Could not add the page. Try again.',
  },  cards: {
    title: "Review", left: "{n} to review", close: "Close", preparing: "Preparing the cards…", noneTitle: "No flashcards in this notebook yet", howTo: "To make one: take the lasso, circle the question and tap \"Make flashcard\"; then circle the answer and tap \"This is the answer\". Every Study (Cornell) page with questions on the left and notes on the right is a flashcard by itself.", doneTitle: "Done! You reviewed {n} cards.", nothingDue: "Nothing to review today.", reviewAll: "Review all ({n})", question: "Question", answer: "Answer", pageN: "p. {n}", showAnswer: "Show the answer", again: "Again", knew: "I knew it", tryFirst: "Try to answer, then look at the answer.", openPage: "Open the page", delete: "Delete flashcard", confirmDelete: "Delete", makeQuestion: "Make flashcard", makeAnswer: "This is the answer", pickAnswer: "Good! Now circle the answer with the lasso and tap \"This is the answer\".", cancel: "Cancel", created: "Flashcard created", createFailed: "Flashcard not saved. Try again.", button: "Flashcards", tipTitle: "New: flashcards", tipStep1: "Take the lasso and circle a question you wrote.", tipStep2: "Tap \"Make flashcard\", then circle the answer and tap \"This is the answer\".", tipStep3: "To review, tap \"Flashcards\" here.", tipOk: "Got it", tipTry: "Try it", coachQuestion: "Circle the question with the lasso, then tap \"Make flashcard\".",
  },
  audio: {
    title: "Record the lecture", hint: "Record audio while you write. When you listen back, tap the yellow dots on the bar to hear what was said when you wrote that part.", record: "Start recording", recording: "Recording", paused: "Paused", pause: "Pause", resume: "Resume", stop: "Stop", saving: "Saving the recording…", saveFailed: "Recording not saved. Try again.", sessionExpired: "Session expired: sign in again.", retry: "Try again", micDenied: "Microphone permission needed: allow it in your browser settings.", notSupported: "This device can't record audio here.", recordings: "Recordings", play: "Play", delete: "Delete recording", confirmDelete: "Delete", deleteFailed: "Couldn't delete it. Try again.", pageN: "p. {n}", position: "Position", speed: "Speed", close: "Close", jumpToWriting: "Go to when you wrote this", marksHint: "Yellow dots: the moments you wrote on this page. Tap one.", noMarks: "You didn't write on this page during this recording.", noMarksOtherPage: "Go to the page where you recorded to see when you wrote.", playFailed: "Can't play the recording.",
  },

  tags: { addTag: 'Add tag', placeholder: 'e.g. Exam, Anatomy…' },
  save: { saving: 'Saving…', saved: 'Saved', offline: 'Offline — will sync' },
  search: { placeholder: 'Search Workspace…', noResults: 'No results', resultsIn: 'in', inNotes: 'In notes and highlights', notesHint: 'Searches text notes and highlighted PDF passages, not handwriting.', pageN: 'page {n}' },
  insight: { title: 'PHYGO Insight', comingSoon: 'Contextual links to PHYGO Knowledge will appear here.' },
  studyPanel: {
    explore: 'Explore with PHYGO',
    title: 'PHYGO Smart Study Panel',
    selectionLabel: 'Selected text',
    loading: 'Searching PHYGO Knowledge…',
    empty: 'No match found in PHYGO Knowledge for this text.',
    error: 'Something went wrong while searching.',
    addToDocument: 'Add to Document',
    addedToDocument: 'Added to document',
    saveToWorkspace: 'Save to Workspace',
    savedToWorkspace: 'Saved to Workspace',
    removeFromWorkspace: 'Remove from Workspace',
    myNote: 'My Note',
    myNotePlaceholder: 'Add a personal note…',
    noteSaved: 'Note saved',
    close: 'Close',
    back: 'Back',
    openInPhygo: 'Open in PHYGO',
    scientificEvidence: 'Scientific Evidence',
    open3dAnatomy: 'Open 3D Anatomy',
    addToConceptMap: 'Add to Concept Map',
    testMe: 'Test Me',
    comingSoon: 'Coming soon',
    relatedConditions: 'Related conditions',
    relatedTests: 'Related tests',
    sections: {
      goals: 'Goals',
      clinical_tests: 'Clinical tests',
      red_flags: 'Red flags',
      typical_exercises: 'Typical exercises',
      outcome_measures: 'Outcome measures',
      progression_criteria: 'Progression criteria',
      return_to_activity_criteria: 'Return-to-activity criteria',
      contraindications: 'Contraindications',
      anatomy: 'Anatomy',
      function: 'Function',
      clinical_relevance: 'Clinical relevance',
      procedure: 'Procedure',
      interpretation: 'Interpretation',
    },
    systems: {
      cardiopulmonary: 'Cardiopulmonary',
      oncology: 'Oncology',
      'pelvic-floor': 'Pelvic Floor',
      endocrine: 'Endocrine',
      urinary: 'Urinary',
      gastrointestinal: 'Gastrointestinal',
      immune: 'Immune',
      hematology: 'Hematology',
    },
  },
  selectionPopup: {
    copy: 'Copy', copied: 'Copied', highlight: 'Highlight', addToNotes: 'Add to notes', addedToNotes: 'Added to notes',
  },
  ask: {
    button: 'Ask PHYGO', title: 'Ask PHYGO', placeholder: 'Ask about this document…', send: 'Send',
    thinking: 'PHYGO is thinking…', limitReached: "You've reached your plan's question limit. Try again later or upgrade your plan.",
    close: 'Close', disclaimer: 'Answers are study support, not definitive clinical advice.', empty: 'Ask your first question about this document.',
    placeholderGeneral: 'Ask PHYGO anything…', emptyGeneral: 'Ask PHYGO about a clinical doubt, a concept to review or an exercise to suggest.',
    genericError: 'Something went wrong.', networkError: 'Network error — please try again.',
  },
}

const es: WorkspaceDict = {
  nav: { workspace: 'Workspace', home: 'Inicio', starred: 'Destacados', trash: 'Papelera' },
  home: {
    title: 'Tu Workspace', subtitle: 'Estudia, organiza y construye tu conocimiento.', continueReading: 'Continúa donde lo dejaste', recent: 'Recientes', starredSection: 'Destacados',
    quickActions: 'Acciones rápidas', newFolder: 'Nueva carpeta', newNotebook: 'Nuevo cuaderno', importPdf: 'Importar PDF',
    empty: 'Tu Workspace está vacío — importa un PDF o crea tu primer cuaderno.',
  },
  folder: { root: 'Mi Workspace', empty: 'Esta carpeta está vacía', documents: 'Documentos', notebooks: 'Cuadernos', folders: 'Carpetas' },
  item: {
    rename: 'Renombrar', move: 'Mover', star: 'Añadir a destacados', unstar: 'Quitar de destacados', color: 'Color',
    delete: 'Mover a la papelera', restore: 'Restaurar', deleteForever: 'Eliminar definitivamente',
    tags: 'Etiquetas', open: 'Abrir', pages: 'páginas', lastOpened: 'Último acceso',
  },
  dialog: {
    newFolderTitle: 'Nueva carpeta', newFolderPlaceholder: 'Nombre de la carpeta',
    newNotebookTitle: 'Nuevo cuaderno', moreOptions: 'Más opciones abajo', newNotebookPlaceholder: 'Nombre del cuaderno',
    renameTitle: 'Renombrar', moveTitle: 'Mover a…', moveToRoot: 'Mi Workspace (raíz)',
    confirmDeleteTitle: '¿Mover a la papelera?', confirmDeleteBody: 'Podrás restaurarlo cuando quieras desde la Papelera.',
    cancel: 'Cancelar', create: 'Crear', save: 'Guardar', move: 'Mover', delete: 'Mover a la papelera',
  },
  import: {
    button: 'Importar documento',
    uploading: 'Subiendo…',
    processing: 'Procesando…',
    converting: 'Convirtiendo a PDF… puede tardar un poco más',
    failed: 'Error al importar',
    unsupportedType: 'Formatos admitidos: PDF, Word (.docx), PowerPoint (.pptx), EPUB, imágenes (.jpg/.png)',
    sofficeMissing: 'Para importar Word o PowerPoint hace falta tener LibreOffice instalado en el ordenador — los PDF, las imágenes y los EPUB siguen funcionando.',
    calibreMissing: 'Para importar EPUB hace falta tener Calibre instalado en el ordenador — los PDF, las imágenes, Word y PowerPoint siguen funcionando.',
  },
  reader: {
    page: 'Página', of: 'de', zoomIn: 'Acercar', zoomOut: 'Alejar', fitWidth: 'Ajustar ancho', fitPage: 'Ajustar página',
    thumbnails: 'Miniaturas', search: 'Buscar en el documento', searchPlaceholder: 'Buscar texto…', noResults: 'Sin resultados',
    matches: 'resultados', bookmarkPage: 'Marcar página', bookmarked: 'Página marcada', focusMode: 'Modo enfoque', exportPdf: 'Exportar PDF',
    loadError: 'No se pudo abrir este documento. Comprueba tu conexión e inténtalo de nuevo.', retry: 'Reintentar',
  },
  annotate: {
    select: 'Seleccionar', pen: 'Bolígrafo', line: 'Línea', rectangle: 'Rectángulo', ellipse: 'Círculo',
    highlighter: 'Resaltador', eraser: 'Borrador', eraserSize: 'Tamaño del borrador', pencilOnlyOn: 'Solo el lápiz dibuja, el dedo desplaza (toca para dibujar también con el dedo)', pencilOnlyOff: 'El dedo también dibuja (toca para dibujar solo con el lápiz)', eraserPrecise: 'Borrador preciso: borra solo por donde pasas', eraserWholeStroke: 'Borrador de trazo: toca un trazo y se borra entero', lasso: 'Lazo: rodea la escritura para moverla', lassoDelete: 'Eliminar selección', lassoDuplicate: 'Duplicar selección', lassoCopy: 'Copiar (y pegar en cualquier página)', lassoCopied: 'Copiado', lassoPaste: 'Pegar', lassoPasteHide: 'Ocultar Pegar', penType: 'Tipo de bolígrafo', lens: 'Lupa de escritura: escribe en grande, en la página queda pequeño', lensHint: 'Escribe aquí en grande: va al recuadro azul de la página', lensMove: 'Arrastra para mover el recuadro', lensBack: 'Atrás', lensForward: 'Adelante', lensNewLine: 'Nueva línea', lensClose: 'Cerrar la lupa', penFountain: 'Pluma (sigue la presión)', penBall: 'Bolígrafo (trazo uniforme)', penBrush: 'Rotulador de pincel (títulos y esquemas)',  lassoColor: 'Cambiar color', favoriteAdd: 'Guardar este lápiz en favoritos', favoriteRemove: 'Quitar este lápiz de favoritos', favoritePen: 'Lápiz favorito', lassoToText: 'Convertir en texto', lassoToTextBusy: 'Leyendo la escritura…', lassoToTextFailed: 'No se pudo leer la escritura. Inténtalo de nuevo.', lassoCut: 'Recortar esta parte', moreColors: 'Más colores', customColor: 'Color personalizado', lassoSnap: 'Copiar como imagen', lassoSnapBusy: 'Copiando…', lassoSnapFailed: 'No se pudo copiar. Inténtalo de nuevo.', lassoEmpty: 'Nada que seleccionar aquí', imageCrop: 'Recortar', imageCropDone: 'Listo', imageRotate: 'Girar 90°', imageDelete: 'Eliminar imagen', text: 'Texto', textPlaceholder: 'Escribe una nota…', shape: 'Forma',
    color: 'Color', thickness: 'Grosor', undo: 'Deshacer', redo: 'Rehacer', clearPage: 'Borrar anotaciones de la página', noBackground: 'Sin fondo', textSize: 'Tamaño del texto', textSmaller: 'Reducir texto', textBigger: 'Ampliar texto', resizeBox: 'Redimensionar cuadro',
    insertImage: 'Insertar imagen', uploadPhoto: 'Subir foto', takePhoto: 'Tomar foto', imageOnly: 'Selecciona un archivo de imagen',
    fileTooLarge: 'Archivo demasiado grande (máx. {max}MB).', sessionExpired: 'Sesión caducada — inicia sesión de nuevo.',
  },
  notebook: {
    newPage: 'Nueva página', duplicatePage: 'Duplicar página', deletePage: 'Eliminar página', template: 'Plantilla',
    templateBlank: 'En blanco', templateRuled: 'Rayada', templateGrid: 'Cuadriculada', templateDotted: 'Punteada', templateCornell: 'Estudio (Cornell)', cornellHint: 'Página para estudiar: a la izquierda palabras clave y preguntas, a la derecha los apuntes de clase, abajo el resumen. Para repasar, tapa los apuntes y responde a las preguntas.', cornellCue: 'Palabras clave y preguntas', cornellNotes: 'Apuntes', cornellSummary: 'Resumen', untitled: 'Cuaderno sin título',
    format: 'Formato', formatA4: 'A4', formatLetter: 'Carta', formatSquare: 'Cuadrado', paperColor: 'Color del papel',
    pageSettings: 'Ajustes de página', deletePageConfirm: '¿Eliminar esta página?', lastPage: 'Un cuaderno debe tener al menos una página', pages: 'Páginas', reorderPage: 'Mantén pulsado y arrastra para mover la página', closePages: 'Cerrar páginas', onlyBookmarked: 'Solo páginas marcadas', pageN: 'Página {n}', addPage: 'Añadir página', pageFromPhoto: 'Página desde una foto', pageFromPhotoHint: 'La foto llena una página nueva en la que puedes escribir.', addingPage: 'Añadiendo la página…', addPageFailed: 'No se pudo añadir la página. Inténtalo de nuevo.',
  },  cards: {
    title: "Repasar", left: "{n} por repasar", close: "Cerrar", preparing: "Preparando las tarjetas…", noneTitle: "Aún no hay tarjetas en este cuaderno", howTo: "Para crear una: toma el lazo, rodea la pregunta y toca «Crear tarjeta»; luego rodea la respuesta y toca «Es la respuesta». Cada página Estudio (Cornell) con preguntas a la izquierda y apuntes a la derecha es una tarjeta por sí sola.", doneTitle: "¡Hecho! Repasaste {n} tarjetas.", nothingDue: "Hoy no hay nada que repasar.", reviewAll: "Repasar todas ({n})", question: "Pregunta", answer: "Respuesta", pageN: "pág. {n}", showAnswer: "Mostrar la respuesta", again: "Otra vez", knew: "Lo sabía", tryFirst: "Intenta responder y luego mira la respuesta.", openPage: "Abrir la página", delete: "Eliminar tarjeta", confirmDelete: "Eliminar", makeQuestion: "Crear tarjeta", makeAnswer: "Es la respuesta", pickAnswer: "¡Bien! Ahora rodea la respuesta con el lazo y toca «Es la respuesta».", cancel: "Cancelar", created: "Tarjeta creada", createFailed: "Tarjeta no guardada. Inténtalo de nuevo.", button: "Tarjetas", tipTitle: "Nuevo: tarjetas de estudio", tipStep1: "Toma el lazo y rodea una pregunta que hayas escrito.", tipStep2: "Toca «Crear tarjeta», luego rodea la respuesta y toca «Es la respuesta».", tipStep3: "Para repasar, toca aquí «Tarjetas».", tipOk: "Entendido", tipTry: "Probar", coachQuestion: "Rodea la pregunta con el lazo y toca «Crear tarjeta».",
  },
  audio: {
    title: "Grabar la clase", hint: "Graba el audio mientras escribes. Al escucharlo, toca los puntos amarillos de la barra para oír lo que se decía cuando escribiste esa parte.", record: "Empezar a grabar", recording: "Grabando", paused: "En pausa", pause: "Pausa", resume: "Reanudar", stop: "Detener", saving: "Guardando la grabación…", saveFailed: "Grabación no guardada. Inténtalo de nuevo.", sessionExpired: "Sesión caducada: vuelve a entrar.", retry: "Reintentar", micDenied: "Hace falta permiso del micrófono: actívalo en los ajustes del navegador.", notSupported: "Este dispositivo no puede grabar audio aquí.", recordings: "Grabaciones", play: "Escuchar", delete: "Eliminar grabación", confirmDelete: "Eliminar", deleteFailed: "No se pudo eliminar. Inténtalo de nuevo.", pageN: "pág. {n}", position: "Posición", speed: "Velocidad", close: "Cerrar", jumpToWriting: "Ir a cuando escribiste esto", marksHint: "Puntos amarillos: los momentos en que escribiste en esta página. Toca uno.", noMarks: "No escribiste en esta página durante esta grabación.", noMarksOtherPage: "Ve a la página donde grabaste para ver cuándo escribiste.", playFailed: "No se puede reproducir la grabación.",
  },

  tags: { addTag: 'Añadir etiqueta', placeholder: 'ej. Examen, Anatomía…' },
  save: { saving: 'Guardando…', saved: 'Guardado', offline: 'Sin conexión — se sincronizará' },
  search: { placeholder: 'Buscar en Workspace…', noResults: 'Sin resultados', resultsIn: 'en', inNotes: 'En notas y pasajes resaltados', notesHint: 'Busca en notas de texto y pasajes resaltados de los PDF, no en la escritura a mano.', pageN: 'página {n}' },
  insight: { title: 'PHYGO Insight', comingSoon: 'Los enlaces contextuales a la Biblioteca PHYGO aparecerán aquí.' },
  studyPanel: {
    explore: 'Explorar con PHYGO',
    title: 'PHYGO Smart Study Panel',
    selectionLabel: 'Texto seleccionado',
    loading: 'Buscando en la Biblioteca PHYGO…',
    empty: 'No se encontró ninguna coincidencia en la Biblioteca PHYGO para este texto.',
    error: 'Algo salió mal durante la búsqueda.',
    addToDocument: 'Añadir al documento',
    addedToDocument: 'Añadido al documento',
    saveToWorkspace: 'Guardar en el Workspace',
    savedToWorkspace: 'Guardado en el Workspace',
    removeFromWorkspace: 'Quitar del Workspace',
    myNote: 'Mi nota',
    myNotePlaceholder: 'Añade una nota personal…',
    noteSaved: 'Nota guardada',
    close: 'Cerrar',
    back: 'Atrás',
    openInPhygo: 'Abrir en PHYGO',
    scientificEvidence: 'Evidencia científica',
    open3dAnatomy: 'Abrir Anatomía 3D',
    addToConceptMap: 'Añadir al mapa conceptual',
    testMe: 'Ponme a prueba',
    comingSoon: 'Próximamente',
    relatedConditions: 'Patologías relacionadas',
    relatedTests: 'Pruebas relacionadas',
    sections: {
      goals: 'Objetivos',
      clinical_tests: 'Pruebas clínicas',
      red_flags: 'Señales de alarma',
      typical_exercises: 'Ejercicios típicos',
      outcome_measures: 'Medidas de resultado',
      progression_criteria: 'Criterios de progresión',
      return_to_activity_criteria: 'Criterios de retorno a la actividad',
      contraindications: 'Contraindicaciones',
      anatomy: 'Anatomía',
      function: 'Función',
      clinical_relevance: 'Relevancia clínica',
      procedure: 'Procedimiento',
      interpretation: 'Interpretación',
    },
    systems: {
      cardiopulmonary: 'Cardiopulmonar',
      oncology: 'Oncología',
      'pelvic-floor': 'Suelo pélvico',
      endocrine: 'Endocrino',
      urinary: 'Urinario',
      gastrointestinal: 'Gastrointestinal',
      immune: 'Inmunitario',
      hematology: 'Hematología',
    },
  },
  selectionPopup: {
    copy: 'Copiar', copied: 'Copiado', highlight: 'Resaltar', addToNotes: 'Añadir a notas', addedToNotes: 'Añadido a notas',
  },
  ask: {
    button: 'Preguntar a PHYGO', title: 'Preguntar a PHYGO', placeholder: 'Pregunta sobre el documento…', send: 'Enviar',
    thinking: 'PHYGO está pensando…', limitReached: 'Has alcanzado el límite de preguntas de tu plan. Inténtalo más tarde o mejora tu plan.',
    close: 'Cerrar', disclaimer: 'Las respuestas son apoyo de estudio, no un consejo clínico definitivo.', empty: 'Haz tu primera pregunta sobre este documento.',
    placeholderGeneral: 'Pregunta lo que quieras a PHYGO…', emptyGeneral: 'Pregunta a PHYGO una duda clínica, un concepto para repasar o un ejercicio para proponer.',
    genericError: 'Algo salió mal.', networkError: 'Error de red — inténtalo de nuevo.',
  },
}

const fr: WorkspaceDict = {
  nav: { workspace: 'Workspace', home: 'Accueil', starred: 'Favoris', trash: 'Corbeille' },
  home: {
    title: 'Votre Workspace', subtitle: 'Étudiez, organisez et construisez vos connaissances.', continueReading: 'Reprendre là où vous en étiez', recent: 'Récents', starredSection: 'Favoris',
    quickActions: 'Actions rapides', newFolder: 'Nouveau dossier', newNotebook: 'Nouveau notebook', importPdf: 'Importer un PDF',
    empty: 'Votre Workspace est vide — importez un PDF ou créez votre premier notebook.',
  },
  folder: { root: 'Mon Workspace', empty: 'Ce dossier est vide', documents: 'Documents', notebooks: 'Notebooks', folders: 'Dossiers' },
  item: {
    rename: 'Renommer', move: 'Déplacer', star: 'Ajouter aux favoris', unstar: 'Retirer des favoris', color: 'Couleur',
    delete: 'Mettre à la corbeille', restore: 'Restaurer', deleteForever: 'Supprimer définitivement',
    tags: 'Tags', open: 'Ouvrir', pages: 'pages', lastOpened: 'Dernier accès',
  },
  dialog: {
    newFolderTitle: 'Nouveau dossier', newFolderPlaceholder: 'Nom du dossier',
    newNotebookTitle: 'Nouveau notebook', moreOptions: 'Plus d’options en dessous', newNotebookPlaceholder: 'Nom du notebook',
    renameTitle: 'Renommer', moveTitle: 'Déplacer vers…', moveToRoot: 'Mon Workspace (racine)',
    confirmDeleteTitle: 'Mettre à la corbeille ?', confirmDeleteBody: 'Vous pourrez le restaurer à tout moment depuis la Corbeille.',
    cancel: 'Annuler', create: 'Créer', save: 'Enregistrer', move: 'Déplacer', delete: 'Mettre à la corbeille',
  },
  import: {
    button: 'Importer un document',
    uploading: 'Envoi…',
    processing: 'Traitement…',
    converting: 'Conversion en PDF… cela peut prendre un peu plus de temps',
    failed: "Échec de l'import",
    unsupportedType: 'Formats pris en charge : PDF, Word (.docx), PowerPoint (.pptx), EPUB, images (.jpg/.png)',
    sofficeMissing: "Pour importer un fichier Word ou PowerPoint, LibreOffice doit être installé sur l'ordinateur — les PDF, les images et les EPUB fonctionnent toujours.",
    calibreMissing: "Pour importer un fichier EPUB, Calibre doit être installé sur l'ordinateur — les PDF, les images, Word et PowerPoint fonctionnent toujours.",
  },
  reader: {
    page: 'Page', of: 'sur', zoomIn: 'Zoomer', zoomOut: 'Dézoomer', fitWidth: 'Ajuster à la largeur', fitPage: 'Ajuster à la page',
    thumbnails: 'Miniatures', search: 'Rechercher dans le document', searchPlaceholder: 'Rechercher du texte…', noResults: 'Aucun résultat',
    matches: 'résultats', bookmarkPage: 'Marquer la page', bookmarked: 'Page marquée', focusMode: 'Mode focus', exportPdf: 'Exporter en PDF',
    loadError: "Impossible d'ouvrir ce document. Vérifiez votre connexion et réessayez.", retry: 'Réessayer',
  },
  annotate: {
    select: 'Sélectionner', pen: 'Stylo', line: 'Ligne', rectangle: 'Rectangle', ellipse: 'Cercle',
    highlighter: 'Surligneur', eraser: 'Gomme', eraserSize: 'Taille de la gomme', pencilOnlyOn: 'Seul le stylet dessine, le doigt fait défiler (touchez pour dessiner aussi au doigt)', pencilOnlyOff: 'Le doigt dessine aussi (touchez pour dessiner seulement au stylet)', eraserPrecise: 'Gomme précise : efface seulement là où vous passez', eraserWholeStroke: 'Gomme à trait : touchez un trait pour l’effacer entièrement', lasso: 'Lasso : entourez l’écriture pour la déplacer', lassoDelete: 'Supprimer la sélection', lassoDuplicate: 'Dupliquer la sélection', lassoCopy: 'Copier (puis coller sur n’importe quelle page)', lassoCopied: 'Copié', lassoPaste: 'Coller', lassoPasteHide: 'Masquer Coller', penType: 'Type de stylo', lens: 'Loupe d’écriture : écris en grand, sur la page c’est petit', lensHint: 'Écris ici en grand : ça va dans le cadre bleu de la page', lensMove: 'Fais glisser pour déplacer le cadre', lensBack: 'Reculer', lensForward: 'Avancer', lensNewLine: 'À la ligne', lensClose: 'Fermer la loupe', penFountain: 'Stylo plume (suit la pression)', penBall: 'Stylo bille (trait régulier)', penBrush: 'Feutre pinceau (titres et schémas)',  lassoColor: 'Changer la couleur', favoriteAdd: 'Enregistrer ce stylo en favori', favoriteRemove: 'Retirer ce stylo des favoris', favoritePen: 'Stylo favori', lassoToText: 'Convertir en texte', lassoToTextBusy: 'Lecture de l’écriture…', lassoToTextFailed: 'Impossible de lire l’écriture. Réessayez.', lassoCut: 'Découper cette partie', moreColors: 'Plus de couleurs', customColor: 'Couleur personnalisée', lassoSnap: 'Copier comme image', lassoSnapBusy: 'Copie…', lassoSnapFailed: 'Copie impossible. Réessayez.', lassoEmpty: 'Rien à sélectionner ici', imageCrop: 'Recadrer', imageCropDone: 'OK', imageRotate: 'Pivoter de 90°', imageDelete: "Supprimer l'image", text: 'Texte', textPlaceholder: 'Écrivez une note…', shape: 'Forme',
    color: 'Couleur', thickness: 'Épaisseur', undo: 'Annuler', redo: 'Rétablir', clearPage: 'Effacer les annotations de la page', noBackground: 'Aucun fond', textSize: 'Taille du texte', textSmaller: 'Réduire le texte', textBigger: 'Agrandir le texte', resizeBox: 'Redimensionner le cadre',
    insertImage: 'Insérer une image', uploadPhoto: 'Importer une photo', takePhoto: 'Prendre une photo', imageOnly: 'Sélectionnez un fichier image',
    fileTooLarge: 'Fichier trop volumineux (max {max}Mo).', sessionExpired: 'Session expirée — veuillez vous reconnecter.',
  },
  notebook: {
    newPage: 'Nouvelle page', duplicatePage: 'Dupliquer la page', deletePage: 'Supprimer la page', template: 'Modèle',
    templateBlank: 'Vierge', templateRuled: 'Lignée', templateGrid: 'Quadrillée', templateDotted: 'Pointillée', templateCornell: 'Étude (Cornell)', cornellHint: 'Une page pour réviser : à gauche mots-clés et questions, à droite les notes du cours, en bas le résumé. Pour réviser, cache les notes et réponds aux questions.', cornellCue: 'Mots-clés et questions', cornellNotes: 'Notes', cornellSummary: 'Résumé', untitled: 'Notebook sans titre',
    format: 'Format', formatA4: 'A4', formatLetter: 'Letter', formatSquare: 'Carré', paperColor: 'Couleur du papier',
    pageSettings: 'Paramètres de la page', deletePageConfirm: 'Supprimer cette page ?', lastPage: 'Un notebook doit garder au moins une page', pages: 'Pages', reorderPage: 'Maintenez puis glissez pour déplacer la page', closePages: 'Fermer les pages', onlyBookmarked: 'Pages avec signet uniquement', pageN: 'Page {n}', addPage: 'Ajouter la page', pageFromPhoto: 'Page depuis une photo', pageFromPhotoHint: 'La photo remplit une nouvelle page sur laquelle vous pouvez écrire.', addingPage: 'Ajout de la page…', addPageFailed: 'Impossible d’ajouter la page. Réessayez.',
  },  cards: {
    title: "Réviser", left: "{n} à réviser", close: "Fermer", preparing: "Je prépare les cartes…", noneTitle: "Pas encore de flashcards dans ce notebook", howTo: "Pour en créer une : prends le lasso, entoure la question et touche « Créer une flashcard » ; puis entoure la réponse et touche « C'est la réponse ». Chaque page Étude (Cornell) avec questions à gauche et notes à droite est une flashcard à elle seule.", doneTitle: "Terminé ! Tu as révisé {n} cartes.", nothingDue: "Rien à réviser aujourd'hui.", reviewAll: "Tout réviser ({n})", question: "Question", answer: "Réponse", pageN: "p. {n}", showAnswer: "Voir la réponse", again: "À revoir", knew: "Je savais", tryFirst: "Essaie de répondre, puis regarde la réponse.", openPage: "Ouvrir la page", delete: "Supprimer la flashcard", confirmDelete: "Supprimer", makeQuestion: "Créer une flashcard", makeAnswer: "C'est la réponse", pickAnswer: "Bien ! Entoure maintenant la réponse au lasso et touche « C'est la réponse ».", cancel: "Annuler", created: "Flashcard créée", createFailed: "Flashcard non enregistrée. Réessaie.", button: "Flashcards", tipTitle: "Nouveau : les flashcards", tipStep1: "Prends le lasso et entoure une question que tu as écrite.", tipStep2: "Touche « Créer une flashcard », puis entoure la réponse et touche « C'est la réponse ».", tipStep3: "Pour réviser, touche ici « Flashcards ».", tipOk: "Compris", tipTry: "Essayer", coachQuestion: "Entoure la question au lasso, puis touche « Créer une flashcard ».",
  },
  audio: {
    title: "Enregistrer le cours", hint: "Enregistre l'audio pendant que tu écris. À la réécoute, touche les points jaunes de la barre pour entendre ce qui se disait quand tu as écrit ce passage.", record: "Démarrer l'enregistrement", recording: "Enregistrement", paused: "En pause", pause: "Pause", resume: "Reprendre", stop: "Arrêter", saving: "J'enregistre…", saveFailed: "Enregistrement non sauvegardé. Réessaie.", sessionExpired: "Session expirée : reconnecte-toi.", retry: "Réessayer", micDenied: "Autorisation du micro nécessaire : active-la dans les réglages du navigateur.", notSupported: "Cet appareil ne peut pas enregistrer ici.", recordings: "Enregistrements", play: "Écouter", delete: "Supprimer l'enregistrement", confirmDelete: "Supprimer", deleteFailed: "Suppression impossible. Réessaie.", pageN: "p. {n}", position: "Position", speed: "Vitesse", close: "Fermer", jumpToWriting: "Aller au moment où tu as écrit ceci", marksHint: "Points jaunes : les moments où tu as écrit sur cette page. Touche-en un.", noMarks: "Tu n'as pas écrit sur cette page pendant cet enregistrement.", noMarksOtherPage: "Va sur la page où tu as enregistré pour voir quand tu as écrit.", playFailed: "Impossible de lire l'enregistrement.",
  },

  tags: { addTag: 'Ajouter un tag', placeholder: 'ex. Examen, Anatomie…' },
  save: { saving: 'Enregistrement…', saved: 'Enregistré', offline: 'Hors ligne — sera synchronisé' },
  search: { placeholder: 'Rechercher dans le Workspace…', noResults: 'Aucun résultat', resultsIn: 'dans', inNotes: 'Dans les notes et passages surlignés', notesHint: 'Cherche dans les notes texte et les passages surlignés des PDF, pas dans l’écriture manuscrite.', pageN: 'page {n}' },
  insight: { title: 'PHYGO Insight', comingSoon: 'Les liens contextuels vers la Bibliothèque PHYGO apparaîtront ici.' },
  studyPanel: {
    explore: 'Explorer avec PHYGO',
    title: 'PHYGO Smart Study Panel',
    selectionLabel: 'Texte sélectionné',
    loading: 'Recherche dans la Bibliothèque PHYGO…',
    empty: 'Aucune correspondance trouvée dans la Bibliothèque PHYGO pour ce texte.',
    error: "Une erreur s'est produite pendant la recherche.",
    addToDocument: 'Ajouter au document',
    addedToDocument: 'Ajouté au document',
    saveToWorkspace: 'Enregistrer dans le Workspace',
    savedToWorkspace: 'Enregistré dans le Workspace',
    removeFromWorkspace: 'Retirer du Workspace',
    myNote: 'Ma note',
    myNotePlaceholder: 'Ajoutez une note personnelle…',
    noteSaved: 'Note enregistrée',
    close: 'Fermer',
    back: 'Retour',
    openInPhygo: 'Ouvrir dans PHYGO',
    scientificEvidence: 'Preuves scientifiques',
    open3dAnatomy: 'Ouvrir Anatomie 3D',
    addToConceptMap: 'Ajouter à la carte conceptuelle',
    testMe: 'Teste-moi',
    comingSoon: 'Bientôt disponible',
    relatedConditions: 'Pathologies associées',
    relatedTests: 'Tests associés',
    sections: {
      goals: 'Objectifs',
      clinical_tests: 'Tests cliniques',
      red_flags: "Signaux d'alarme",
      typical_exercises: 'Exercices typiques',
      outcome_measures: 'Mesures de résultat',
      progression_criteria: 'Critères de progression',
      return_to_activity_criteria: "Critères de retour à l'activité",
      contraindications: 'Contre-indications',
      anatomy: 'Anatomie',
      function: 'Fonction',
      clinical_relevance: 'Pertinence clinique',
      procedure: 'Procédure',
      interpretation: 'Interprétation',
    },
    systems: {
      cardiopulmonary: 'Cardiopulmonaire',
      oncology: 'Oncologie',
      'pelvic-floor': 'Plancher pelvien',
      endocrine: 'Endocrinien',
      urinary: 'Urinaire',
      gastrointestinal: 'Gastro-intestinal',
      immune: 'Immunitaire',
      hematology: 'Hématologie',
    },
  },
  selectionPopup: {
    copy: 'Copier', copied: 'Copié', highlight: 'Surligner', addToNotes: 'Ajouter aux notes', addedToNotes: 'Ajouté aux notes',
  },
  ask: {
    button: 'Demander à PHYGO', title: 'Demander à PHYGO', placeholder: 'Une question sur ce document…', send: 'Envoyer',
    thinking: 'PHYGO réfléchit…', limitReached: 'Vous avez atteint la limite de questions de votre forfait. Réessayez plus tard ou passez à un forfait supérieur.',
    close: 'Fermer', disclaimer: "Les réponses sont un support d'étude, pas un avis clinique définitif.", empty: 'Posez votre première question sur ce document.',
    placeholderGeneral: 'Demandez ce que vous voulez à PHYGO…', emptyGeneral: 'Demandez à PHYGO un doute clinique, une notion à revoir ou un exercice à proposer.',
    genericError: "Une erreur s'est produite.", networkError: 'Erreur réseau — veuillez réessayer.',
  },
}

export const WORKSPACE_STRINGS: Record<AppLang, WorkspaceDict> = { it, en, es, fr }

/** Convenience hook, mirrors useUiStrings() from LanguageContext but for Workspace-only copy. */
export function useWorkspaceUi() {
  const { lang } = useLanguage()
  return WORKSPACE_STRINGS[lang]
}
