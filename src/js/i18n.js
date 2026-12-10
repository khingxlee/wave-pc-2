import DATA from './i18n-data.js';

/** Strings that exist only in the desktop app (English; other languages fall back to it). */
const EXTRA = {
  en: {
    nav_folders: 'Folders', sources: 'Music folders', add_folder: 'Add folder', remove: 'Remove', rescan: 'Scan now',
    no_folders: 'No folders yet. Add the folders that hold your music.', scanning_n: 'Scanning… {0} of {1}',
    loading_song: 'Loading…', cant_play: 'This file couldn\u2019t be played', volume: 'Volume',
    menu_reveal: 'Show in File Explorer', menu_trash: 'Move to Recycle Bin', trash_title: 'Move to Recycle Bin?',
    trash_msg: '\u201C{0}\u201D will be moved to the Recycle Bin.', trashed_toast: 'Moved to the Recycle Bin',
    cover_saved_pc: 'Album cover saved to Pictures\\Wave', eq_on: 'On', eq_preamp: 'Bass boost', eq_loud: 'Loudness boost',
    open_player: 'Open player', queue: 'Queue', drop_hint: 'Drop audio files or folders here', playlist_empty: 'This playlist is empty',
    remove_from_playlist: 'Remove from playlist', songs_n: '{0} songs', albums_n: '{0} albums', shortcuts: 'Keyboard shortcuts',
    shortcuts_text: 'Space  play / pause\nLeft / Right  seek\nUp / Down  volume\nN / P  next / previous\nL  lyrics\nA / B  set loop points, C clears\nCtrl+F  search\nEsc  close',
    help_text_pc: '• Click a song to play it. Click the bar at the bottom to open the player.\n• Pitch and Tempo change the sound. The mark in the middle is the original.\n• A and B loop a part of the song.\n• The lyrics button opens full-screen lyrics.\n• Right-click a song for more actions.\n• Add your music folders under Folders, then press Scan now.',
    no_lyrics_load: 'Loading lyrics…', language_auto: 'System default', lyr_translated: 'Translated', file_menu: 'File',
    backup_export_hint: 'Saves playlists and per-song tempo and pitch', open_failed: 'Couldn\u2019t open that file',
    sources_sub: 'Wave looks for music in these folders', restore: 'Restore', version_x: 'Version {0}'
  }
};


/** Texts that replace the Android ones (the PC app has no tempo / pitch / loop / waveform). All six languages. */
const FIX = {
  en: {
    about_text: 'A clean, fast music player for your PC. Browse your library by song, album, artist and folder, read synced lyrics, shape the sound with the equalizer and effects, and enjoy smooth, fluid animations.',
    tagline: 'Your music, your way', st_export_sub: 'Save your playlists to a file',
    help_text_pc: '\u2022 Click a song to play it. Click the bar at the bottom to open the player.\n\u2022 In the player, the \u22EE menu has the tag editor, the album cover and file options.\n\u2022 Open Lyrics for full-screen synced lyrics: tap a line to jump to it, and tap the Tt button to change the text size.\n\u2022 Open Up next to see the queue: drag the handle to reorder it and tap a song to play it.\n\u2022 Right-click a song (or click \u22EE) for more actions.\n\u2022 Add your music folders under Folders, then press Scan now.\n\u2022 Play / Pause, Next and Previous keys on your keyboard control Wave even when it is in the background.',
    shortcuts_text: 'Space  play / pause\nLeft / Right  seek\nUp / Down  volume\nN / P  next / previous\nL  lyrics\nCtrl+F  search\nEsc  close\nMedia keys  play / pause, next, previous'
  },
  es: {
    about_text: 'Un reproductor de m\u00FAsica limpio y r\u00E1pido para tu PC. Explora tu biblioteca por canci\u00F3n, \u00E1lbum, artista y carpeta, lee letras sincronizadas, da forma al sonido con el ecualizador y los efectos, y disfruta de animaciones fluidas.',
    tagline: 'Tu m\u00FAsica, a tu manera', st_export_sub: 'Guarda tus listas de reproducci\u00F3n en un archivo',
    help_text_pc: '\u2022 Haz clic en una canci\u00F3n para reproducirla. Haz clic en la barra inferior para abrir el reproductor.\n\u2022 En el reproductor, el men\u00FA \u22EE tiene el editor de etiquetas, la car\u00E1tula y las opciones del archivo.\n\u2022 Abre Letras para ver la letra sincronizada a pantalla completa: toca una l\u00EDnea para saltar a ella y toca el bot\u00F3n Tt para cambiar el tama\u00F1o del texto.\n\u2022 Abre Siguiente para ver la cola: arrastra el control para reordenarla y toca una canci\u00F3n para reproducirla.\n\u2022 Haz clic derecho en una canci\u00F3n (o en \u22EE) para ver m\u00E1s acciones.\n\u2022 A\u00F1ade tus carpetas de m\u00FAsica en Carpetas y pulsa Analizar ahora.\n\u2022 Las teclas Reproducir / Pausa, Siguiente y Anterior del teclado controlan Wave incluso en segundo plano.'
  },
  fr: {
    about_text: 'Un lecteur de musique simple et rapide pour votre PC. Parcourez votre biblioth\u00E8que par titre, album, artiste et dossier, lisez les paroles synchronis\u00E9es, fa\u00E7onnez le son avec l\u2019\u00E9galiseur et les effets, et profitez d\u2019animations fluides.',
    tagline: 'Votre musique, \u00E0 votre fa\u00E7on', st_export_sub: 'Enregistrer vos listes de lecture dans un fichier',
    help_text_pc: '\u2022 Cliquez sur un titre pour le lire. Cliquez sur la barre du bas pour ouvrir le lecteur.\n\u2022 Dans le lecteur, le menu \u22EE contient l\u2019\u00E9diteur de balises, la pochette et les options du fichier.\n\u2022 Ouvrez les paroles en plein \u00E9cran : touchez une ligne pour y aller, et le bouton Tt pour changer la taille du texte.\n\u2022 Ouvrez \u00C0 suivre pour voir la file : faites glisser la poign\u00E9e pour la r\u00E9organiser et touchez un titre pour le lire.\n\u2022 Clic droit sur un titre (ou \u22EE) pour plus d\u2019actions.\n\u2022 Ajoutez vos dossiers de musique dans Dossiers, puis appuyez sur Analyser maintenant.\n\u2022 Les touches Lecture / Pause, Suivant et Pr\u00E9c\u00E9dent du clavier commandent Wave m\u00EAme en arri\u00E8re-plan.'
  },
  de: {
    about_text: 'Ein schlanker, schneller Musikplayer f\u00FCr deinen PC. Durchsuche deine Bibliothek nach Titel, Album, K\u00FCnstler und Ordner, lies synchronisierte Songtexte, forme den Klang mit Equalizer und Effekten und genie\u00DFe fl\u00FCssige Animationen.',
    tagline: 'Deine Musik, auf deine Art', st_export_sub: 'Deine Wiedergabelisten in einer Datei speichern',
    help_text_pc: '\u2022 Klicke auf einen Titel, um ihn abzuspielen. Klicke auf die Leiste unten, um den Player zu \u00F6ffnen.\n\u2022 Im Player enth\u00E4lt das Men\u00FC \u22EE den Tag-Editor, das Albumcover und Dateioptionen.\n\u2022 \u00D6ffne die Songtexte im Vollbild: Tippe auf eine Zeile, um dorthin zu springen, und auf Tt, um die Textgr\u00F6\u00DFe zu \u00E4ndern.\n\u2022 \u00D6ffne \u201EAls N\u00E4chstes\u201C f\u00FCr die Warteschlange: Ziehe am Griff, um sie umzusortieren, und tippe auf einen Titel zum Abspielen.\n\u2022 Rechtsklick auf einen Titel (oder \u22EE) f\u00FCr weitere Aktionen.\n\u2022 F\u00FCge deine Musikordner unter Ordner hinzu und dr\u00FCcke Jetzt scannen.\n\u2022 Die Tasten Wiedergabe / Pause, Weiter und Zur\u00FCck steuern Wave auch im Hintergrund.'
  },
  pt: {
    about_text: 'Um reprodutor de m\u00FAsica limpo e r\u00E1pido para o seu PC. Explore a biblioteca por m\u00FAsica, \u00E1lbum, artista e pasta, leia letras sincronizadas, molde o som com o equalizador e os efeitos e aproveite anima\u00E7\u00F5es fluidas.',
    tagline: 'Sua m\u00FAsica, do seu jeito', st_export_sub: 'Salve suas playlists em um arquivo',
    help_text_pc: '\u2022 Clique em uma m\u00FAsica para tocar. Clique na barra inferior para abrir o player.\n\u2022 No player, o menu \u22EE tem o editor de tags, a capa do \u00E1lbum e as op\u00E7\u00F5es do arquivo.\n\u2022 Abra as letras em tela cheia: toque numa linha para ir at\u00E9 ela e no bot\u00E3o Tt para mudar o tamanho do texto.\n\u2022 Abra A seguir para ver a fila: arraste a al\u00E7a para reordenar e toque numa m\u00FAsica para tocar.\n\u2022 Clique com o bot\u00E3o direito numa m\u00FAsica (ou em \u22EE) para mais a\u00E7\u00F5es.\n\u2022 Adicione suas pastas de m\u00FAsica em Pastas e pressione Verificar agora.\n\u2022 As teclas Reproduzir / Pausar, Pr\u00F3xima e Anterior do teclado controlam o Wave mesmo em segundo plano.'
  },
  ar: {
    about_text: '\u0645\u0634\u063A\u0651\u0644 \u0645\u0648\u0633\u064A\u0642\u0649 \u0623\u0646\u064A\u0642 \u0648\u0633\u0631\u064A\u0639 \u0644\u062C\u0647\u0627\u0632\u0643. \u062A\u0635\u0641\u0651\u062D \u0645\u0643\u062A\u0628\u062A\u0643 \u062D\u0633\u0628 \u0627\u0644\u0623\u063A\u0646\u064A\u0629 \u0648\u0627\u0644\u0623\u0644\u0628\u0648\u0645 \u0648\u0627\u0644\u0641\u0646\u0627\u0646 \u0648\u0627\u0644\u0645\u062C\u0644\u062F\u060C \u0648\u0627\u0642\u0631\u0623 \u0627\u0644\u0643\u0644\u0645\u0627\u062A \u0627\u0644\u0645\u062A\u0632\u0627\u0645\u0646\u0629\u060C \u0648\u0627\u0636\u0628\u0637 \u0627\u0644\u0635\u0648\u062A \u0628\u0627\u0644\u0645\u0639\u0627\u062F\u0644 \u0648\u0627\u0644\u0645\u0624\u062B\u0631\u0627\u062A\u060C \u0648\u0627\u0633\u062A\u0645\u062A\u0639 \u0628\u0631\u0633\u0648\u0645 \u0645\u062A\u062D\u0631\u0643\u0629 \u0633\u0644\u0633\u0629.',
    tagline: '\u0645\u0648\u0633\u064A\u0642\u0627\u0643 \u0628\u0637\u0631\u064A\u0642\u062A\u0643', st_export_sub: '\u0627\u062D\u0641\u0638 \u0642\u0648\u0627\u0626\u0645 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0641\u064A \u0645\u0644\u0641',
    help_text_pc: '\u2022 \u0627\u0646\u0642\u0631 \u0639\u0644\u0649 \u0623\u063A\u0646\u064A\u0629 \u0644\u062A\u0634\u063A\u064A\u0644\u0647\u0627. \u0627\u0646\u0642\u0631 \u0639\u0644\u0649 \u0627\u0644\u0634\u0631\u064A\u0637 \u0627\u0644\u0633\u0641\u0644\u064A \u0644\u0641\u062A\u062D \u0627\u0644\u0645\u0634\u063A\u0651\u0644.\n\u2022 \u0641\u064A \u0627\u0644\u0645\u0634\u063A\u0651\u0644 \u062A\u062C\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u22EE \u0645\u062D\u0631\u0631 \u0627\u0644\u0648\u0633\u0648\u0645 \u0648\u063A\u0644\u0627\u0641 \u0627\u0644\u0623\u0644\u0628\u0648\u0645 \u0648\u062E\u064A\u0627\u0631\u0627\u062A \u0627\u0644\u0645\u0644\u0641.\n\u2022 \u0627\u0641\u062A\u062D \u0627\u0644\u0643\u0644\u0645\u0627\u062A \u0628\u0645\u0644\u0621 \u0627\u0644\u0634\u0627\u0634\u0629: \u0627\u0636\u063A\u0637 \u0639\u0644\u0649 \u0633\u0637\u0631 \u0644\u0644\u0627\u0646\u062A\u0642\u0627\u0644 \u0625\u0644\u064A\u0647\u060C \u0648\u0639\u0644\u0649 \u0632\u0631 Tt \u0644\u062A\u063A\u064A\u064A\u0631 \u062D\u062C\u0645 \u0627\u0644\u0646\u0635.\n\u2022 \u0627\u0641\u062A\u062D \u0627\u0644\u062A\u0627\u0644\u064A \u0644\u0631\u0624\u064A\u0629 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0627\u0646\u062A\u0638\u0627\u0631: \u0627\u0633\u062D\u0628 \u0627\u0644\u0645\u0642\u0628\u0636 \u0644\u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u062A\u0631\u062A\u064A\u0628 \u0648\u0627\u0636\u063A\u0637 \u0639\u0644\u0649 \u0623\u063A\u0646\u064A\u0629 \u0644\u062A\u0634\u063A\u064A\u0644\u0647\u0627.\n\u2022 \u0627\u0646\u0642\u0631 \u0628\u0627\u0644\u0632\u0631 \u0627\u0644\u0623\u064A\u0645\u0646 \u0639\u0644\u0649 \u0623\u063A\u0646\u064A\u0629 (\u0623\u0648 \u22EE) \u0644\u0645\u0632\u064A\u062F \u0645\u0646 \u0627\u0644\u0625\u062C\u0631\u0627\u0621\u0627\u062A.\n\u2022 \u0623\u0636\u0641 \u0645\u062C\u0644\u062F\u0627\u062A \u0645\u0648\u0633\u064A\u0642\u0627\u0643 \u0645\u0646 \u0627\u0644\u0645\u062C\u0644\u062F\u0627\u062A \u062B\u0645 \u0627\u0636\u063A\u0637 \u0641\u062D\u0635 \u0627\u0644\u0622\u0646.\n\u2022 \u0645\u0641\u0627\u062A\u064A\u062D \u062A\u0634\u063A\u064A\u0644/\u0625\u064A\u0642\u0627\u0641 \u0648\u0627\u0644\u062A\u0627\u0644\u064A \u0648\u0627\u0644\u0633\u0627\u0628\u0642 \u0641\u064A \u0644\u0648\u062D\u0629 \u0627\u0644\u0645\u0641\u0627\u062A\u064A\u062D \u062A\u062A\u062D\u0643\u0645 \u0641\u064A Wave \u062D\u062A\u0649 \u0641\u064A \u0627\u0644\u062E\u0644\u0641\u064A\u0629.'
  }
};

let lang = 'en';
export const LANGS = [['auto', null], ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['ar', 'العربية']];

export function setLang(code) {
  if (code === 'auto' || !DATA[code]) code = (navigator.language || 'en').slice(0, 2).toLowerCase();
  lang = DATA[code] ? code : 'en';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  return lang;
}
export const currentLang = () => lang;

export function t(key, ...args) {
  let s = (FIX[lang] && FIX[lang][key]) ?? (DATA[lang] && DATA[lang][key]) ?? (EXTRA[lang] && EXTRA[lang][key]) ?? FIX.en[key] ?? DATA.en[key] ?? EXTRA.en[key] ?? key;
  args.forEach((a, i) => { s = s.split('{' + i + '}').join(String(a)); });
  return s;
}
