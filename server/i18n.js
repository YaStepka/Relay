'use strict';
// Interface labels. Keys are the exact English text the app shows; the page swaps whole labels.
// Czech is written by hand. Other languages are machine-translated from these keys and cached.
const CS = {
  // navigation
  'Home': 'Domů', 'Discover': 'Objevovat', 'Collabs': 'Spolupráce', 'Growth': 'Růst', 'Learn': 'Učení',
  'Back': 'Zpět', 'Save': 'Uložit', 'Cancel': 'Zrušit', 'Done': 'Hotovo', 'Send': 'Odeslat', 'Add': 'Přidat',
  'Publish': 'Zveřejnit', 'Later': 'Později', 'See all': 'Zobrazit vše', 'All': 'Vše', 'Filters': 'Filtry',
  // home
  'Active collabs': 'Aktivní spolupráce', 'Waiting for you': 'Čeká na vás', 'New strong matches': 'Nové silné shody',
  'Customers to go': 'Zbývá zákazníků', 'first customers': 'prvních zákazníků', 'Suggested action': 'Doporučený krok',
  'Start swiping': 'Začít swipovat', 'Top matches': 'Nejlepší shody', 'Active collaborations': 'Aktivní spolupráce',
  'Next mission': 'Další mise', 'Recent activity': 'Nedávná aktivita', 'No active collaborations yet.': 'Zatím žádné aktivní spolupráce.',
  'Find collaborators': 'Najít spolupracovníky', 'Confirm their work': 'Potvrďte jejich práci', 'Not accurate': 'Nesedí to', 'Confirm': 'Potvrdit',
  'Your starter sets': 'Vaše startovní sady',
  // discover
  'People': 'Lidé', 'Opportunities': 'Příležitosti', 'I can help': 'Můžu pomoct', 'Ask to join': 'Požádat o připojení',
  'Your open offer': 'Vaše otevřená nabídka', 'You have seen everyone': 'Viděli jste všechny', 'Start over': 'Začít znovu',
  'Role': 'Role', 'Availability': 'Dostupnost', 'Everyone': 'Všichni', 'Founders': 'Zakladatelé', 'Creators': 'Tvůrci',
  'Marketers': 'Marketéři', 'Communities': 'Komunity', 'Any': 'Kdokoli', 'Online': 'Online', 'In person': 'Osobně',
  'No open opportunities right now.': 'Teď tu nejsou žádné příležitosti.', 'Offers': 'Nabízí', 'Looking for': 'Hledá',
  'Send a proposal': 'Poslat návrh', 'Invite to a team': 'Pozvat do týmu', 'See their proven work': 'Ověřená práce',
  // collabs
  'New matches': 'Nové shody', 'Active': 'Aktivní', 'Proposals': 'Návrhy', 'My offers': 'Moje nabídky',
  'Work with more than one person': 'Spolupracujte s více lidmi', 'Find a team': 'Najít tým', 'Start from scratch': 'Začít od nuly',
  'Nothing here yet.': 'Zatím tu nic není.', 'Close offer': 'Uzavřít nabídku', 'No open offers.': 'Žádné otevřené nabídky.', 'Create an offer': 'Vytvořit nabídku',
  'Proposal for you': 'Návrh pro vás', 'Waiting for reply': 'Čeká na odpověď', 'Confirm agreement': 'Potvrdit dohodu',
  'In progress': 'Probíhá', 'Completed': 'Dokončeno', 'Declined': 'Odmítnuto', 'You left': 'Odešli jste',
  // workspace
  'Chat': 'Chat', 'Tasks': 'Úkoly', 'Team': 'Tým', 'Agreement': 'Dohoda', 'Files': 'Soubory', 'Message': 'Zpráva',
  'Add a task': 'Přidat úkol', 'Anyone': 'Kdokoli', 'Any time': 'Kdykoli', 'No files yet.': 'Zatím žádné soubory.', 'No tasks yet.': 'Zatím žádné úkoly.',
  'Share a file': 'Sdílet soubor', 'sample': 'ukázka', 'The baton is here': 'Štafeta je tady', 'You': 'Vy',
  'My part is done': 'Moje část je hotová', 'Confirm completion': 'Potvrdit dokončení', 'Your next task waits for the team': 'Váš další úkol čeká na tým',
  'Results and proof': 'Výsledky a důkazy', 'Log one': 'Zapsat', 'Add to your portfolio': 'Přidat do portfolia', 'In your portfolio': 'Ve vašem portfoliu',
  'Show files on public pages': 'Zobrazit soubory na veřejných stránkách', 'Rate your team': 'Ohodnoťte tým',
  'Decline': 'Odmítnout', 'Change': 'Změnit', 'Accept': 'Přijmout', 'Withdraw': 'Stáhnout', 'Withdraw proposal': 'Stáhnout návrh',
  'Withdraw project': 'Stáhnout projekt', 'Preview: they accept': 'Ukázka: přijmou', 'I agree to these terms': 'Souhlasím s podmínkami',
  'Review in Team': 'Zkontrolovat v Týmu', 'Organizer': 'Organizátor', 'In': 'V týmu', 'Invited': 'Pozván', 'Wants changes': 'Chce změny',
  'Asked to join': 'Chce se přidat', 'Left': 'Odešel', 'Confirmed': 'Potvrzeno', 'Not confirmed': 'Nepotvrzeno', 'Part done': 'Část hotová',
  'Working': 'Pracuje', 'Remove': 'Odebrat', 'Let them in': 'Přijmout do týmu', 'Accept changes': 'Přijmout změny', 'Open spots': 'Volná místa',
  'Invite': 'Pozvat', 'Start with who is in': 'Začít s těmi, kdo jsou', 'Leave the project': 'Opustit projekt', 'Leave': 'Odejít', 'Stay': 'Zůstat',
  'Deadline': 'Termín', 'You give': 'Dáváte', 'You receive': 'Dostáváte', 'You get': 'Dostanete', 'Deliverables': 'Výstupy',
  'Content ownership': 'Vlastnictví obsahu', 'Cancellation': 'Zrušení', 'Open spot': 'Volné místo', 'How it starts and ends': 'Jak to začíná a končí',
  'If someone drops out': 'Když někdo odstoupí', 'Translated': 'Přeloženo', 'Show original': 'Zobrazit originál', 'Show translation': 'Zobrazit překlad',
  // team builder and suggestions
  'New team project': 'Nový týmový projekt', 'Title': 'Název', 'How the team works': 'Jak tým funguje', 'Still looking for (optional)': 'Ještě hledáme (nepovinné)',
  'Nobody else': 'Nikoho dalšího', 'Choose someone': 'Vyberte někoho', 'Nobody': 'Nikdo', 'They give': 'Dávají', 'They get': 'Dostávají',
  'Exchange type': 'Typ výměny', 'Build a team': 'Sestavit tým', 'Trade circles': 'Výměnné kruhy', 'Start this circle': 'Založit tento kruh',
  'People for each of your needs': 'Lidé pro každou vaši potřebu', 'Start a squad with these people': 'Založit tým s těmito lidmi',
  'Start a team from scratch': 'Založit tým od nuly', 'Nobody yet': 'Zatím nikdo',
  // growth
  'Log a customer': 'Zapsat zákazníka', 'Where customers came from': 'Odkud zákazníci přišli', 'Growth missions': 'Růstové mise',
  'Latest customers': 'Poslední zákazníci', 'Logged with source': 'Zapsáno se zdrojem', 'Revenue, CZK': 'Tržby, Kč', 'Name or initials': 'Jméno nebo iniciály',
  'Where they came from': 'Odkud přišli', 'Amount, CZK': 'Částka, Kč', 'Log your first customer': 'Zapište prvního zákazníka',
  // profile and proof
  'Profile': 'Profil', 'Proof of work': 'Doklad o práci', 'verified': 'ověřeno', 'customers helped': 'pomohli získat zákazníků', 'on time': 'včas',
  'Add work done outside RELAY': 'Přidat práci mimo RELAY', 'See your public page': 'Zobrazit veřejnou stránku', 'Demo accounts have no public page.': 'Demo účty nemají veřejnou stránku.',
  'Hide': 'Skrýt', 'Show': 'Zobrazit', '✓ Verified on RELAY': '✓ Ověřeno na RELAY', '✓ Partner-confirmed': '✓ Potvrzeno partnerem', 'Self-reported': 'Uvedeno samotným autorem',
  'About you': 'O vás', 'Name': 'Jméno', 'Location': 'Místo', 'Skills and experience': 'Dovednosti a zkušenosti', 'Short introduction': 'Krátké představení',
  'Collaboration': 'Spolupráce', 'Roles': 'Role', 'Business': 'Firma', 'Business name': 'Název firmy', 'Product or service': 'Produkt nebo služba',
  'Ideal customer': 'Ideální zákazník', 'What I can offer': 'Co můžu nabídnout', 'What I am looking for': 'Co hledám', 'Redo onboarding': 'Projít úvod znovu',
  'Beginner mode': 'Režim začátečníka', 'On': 'Zapnuto', 'Off': 'Vypnuto', 'Reset sample data': 'Obnovit ukázková data', 'Log out': 'Odhlásit se',
  'Language': 'Jazyk', 'Translate chats automatically': 'Automaticky překládat chaty', 'Exploring the private demo': 'Prohlížíte soukromé demo',
  'Project': 'Projekt', 'What you did': 'Co jste udělali', 'Result': 'Výsledek', 'Link': 'Odkaz', 'Files to show': 'Soubory k zobrazení',
  'Chat messages are translated into your language automatically. Press “Show original” under a message to see what was written.': 'Zprávy v chatu se automaticky překládají do vašeho jazyka. Původní text uvidíte po stisknutí „Zobrazit originál“ pod zprávou.',
  'More languages and chat translation turn on when the server has translation set up.': 'Další jazyky a překlad chatu se zapnou, až bude na serveru nastavený překlad.',
  // badges, language picker, sign-in
  'This is who builds the product': 'Tohle je ten, kdo staví produkt', 'This is who makes the content': 'Tohle je ten, kdo tvoří obsah',
  'This is who gets the word out': 'Tohle je ten, kdo šíří zprávu', 'This is who brings the crowd': 'Tohle je ten, kdo přivede lidi',
  'Occupation': 'Povolání', 'Badge line': 'Text na visačce', 'City or time zone': 'Město nebo časové pásmo',
  'RELAY collaborations happen online, so this only helps plan calls.': 'Spolupráce na RELAY probíhají online, takže to jen pomáhá plánovat hovory.',
  'Search': 'Hledat', 'Needs translation on the server': 'Vyžaduje překlad na serveru',
  'This language needs translation set up on the server.': 'Tento jazyk vyžaduje nastavený překlad na serveru.',
  'Pass the baton.': 'Předej štafetu.', 'Grow together.': 'Rosťte společně.',
  'Swap skills, products and audiences online to win your first 100 customers. No ad budget needed.': 'Vyměňujte si online dovednosti, produkty a publikum a získejte prvních 100 zákazníků. Bez rozpočtu na reklamu.',
  'Welcome back': 'Vítejte zpět', 'Log in to see your matches and collaborations.': 'Přihlaste se a uvidíte své shody a spolupráce.',
  'or': 'nebo', 'New to RELAY?': 'Jste na RELAY noví?', 'Create an account': 'Vytvořit účet',
  'The demo is a private sample just for you. It is deleted after 24 hours.': 'Demo je soukromá ukázka jen pro vás. Po 24 hodinách se smaže.',
  'Welcome to RELAY': 'Vítejte v RELAY',
  // auth
  'Full name': 'Celé jméno', 'Email': 'E-mail', 'Password': 'Heslo', 'Create account': 'Vytvořit účet', 'Log in': 'Přihlásit se',
  'Already have an account?': 'Už máte účet?', 'Explore the demo without an account': 'Vyzkoušet demo bez účtu', 'At least 8 characters.': 'Alespoň 8 znaků.',
  'I agree to the community rules and privacy policy': 'Souhlasím s pravidly komunity a zásadami ochrany soukromí'
};

module.exports = { CS, UI_KEYS: Object.keys(CS) };
