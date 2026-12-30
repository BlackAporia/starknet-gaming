# Proofy: Q-Day

A one-finger cartoon that gets people ready for Starknet L1, at `/qday/`. Proofy teleports from the bunker into the real world
and protects Starknet from MIMIC (an AI that copies faces and voices) and Machine Q (a quantum computer).

- **Episode 1**: about four minutes, 19 scenes, nine of them played rather than watched, then "True or cartoon?" with sources.
- **Episode 2, "Version 0.1"**: about four minutes, 13 scenes, behind the door of Sector 7. The first Proofy is 22 pixels wide and lives in the store of
  old versions. MIMIC came in through his old lock, and the player decides: delete him or change the lock. The address stays, the lock changes.
  Then five facts with sources, and version 0.1 walks next to the player's Proofy.
- **The road to Starknet L1**: six drills of about twenty seconds. Four are the design rules of the L1 (simplicity, deliberation, agility, vigilance),
  two are about AI and quantum machines. Every drill ends with what it means in real life and a link to starknet.io. Whoever passes all six
  gets "L1" next to the name in the table and a picture to share.
- English is the main language and the only one with voices. Ukrainian is a translation of the text. The music was written for the game.
- **Night Watch**: the competition. One night a day, the same for everyone; about two minutes. A different mood every weekday.
- **One of them is lying**: in the middle of every night MIMIC turns up with Proofy's face on. Seven seconds to tap the real one. The puddle tells the truth.
- After a night the player gets a picture with the score and the look of their Proofy, ready for X, Telegram and Discord.
- Duels by link, invites, daily and one-time quests, days in a row, a season pass, looks.
- **Sector 7**: a picture of 100 × 100 pixels that all players draw together, one pixel for every proof of a counted night. The face comes last.
  Episode 2 opens with the last pixel, or on the date in `config.js` if that comes first.
- **The list before the start**: "who is lying?", a numbered ticket for X, and the game opens at once. Switched off on December 18, 2026: the game is open for everybody.
- A word hidden in the teaser on X opens a glow that cannot be bought.

No build step, no new services: static files plus one serverless function on the Redis that `/start` already uses.

## Files

| File | What is in it |
| --- | --- |
| `qday/config.js` | the list and its dates, the season, the date of the L1 testnet, links, prices, partner slot |
| `qday/text.js` | every word, as `[English, Ukrainian]` |
| `qday/rules.js` | the rules: waves, bots, cards, score, quests, pass, shop. Used by the page **and** by the server |
| `qday/story.js` | episode 1, scene by scene |
| `qday/ep2.js` | episode 2: its words, places, scenes and facts, all in one file |
| `qday/stage.js`, `sound.js`, `game.js`, `style.css` | picture, sound, screens |
| `qday/drills.js` | the six drills and the screen made of dots they are played on |
| `qday/list.js` | the list before the start |
| `qday/dots.js` | everything made of dots: the title, the flash between two places, the picture to share |
| `qday/sector.js` | the picture of Sector 7: 32 colours and 10,000 pixels in the order they appear, and the code that draws it |
| `qday/manifest.webmanifest` | lets a phone put the game on the home screen |
| `api/qday.js` | tables, duels, invites, quests, drills, the list |
| `assets/qday/` | art (2.1 MB), `card.jpg` is the preview of the link, `promo.webp` the picture on the homepage |
| `assets/audio/qday/` | eight music tracks (`m_*.mp3`, 2.2 MB) and the recorded lines in `en/` (85 files, 2.2 MB) |

## Scores cannot be sent by hand

The browser never sends a score. It sends the list of taps, and `api/qday.js` plays the same night again with the same
`rules.js` and ranks its own result. It also checks that the night took as long as it should, that the ticket belongs to
the player and that it is used once. If you change numbers in `rules.js`, deploy the page and the API together
(one commit does it); nights that are being played at that moment will be refused.

## Everyday things

- **Change a line**: `text.js`. Phone calls must stay in the same order as `SCAM` in `rules.js`. Record the line again too, or delete its
  file: a line without a recording is babbled in syllables cut from Proofy's own voice.
  At the winter party (`/qday/tree/`) nothing is babbled: every joke (`j0`…), every thing on the wall (`w-…`) and every surprise (`f-…`)
  has its own file in `assets/audio/qday/en/`. A new line there needs a new recording.
- **Record a line again**: replace `assets/audio/qday/en/<id>.mp3`; the id is the name of the line in `text.js` (`b1`, `c3`, …),
  `k0`–`k21` are the phone calls in the order of `SCAM`, `d_ai` … `d_watch` the last words of the drills. The balloon and the mouth follow the length and the loudness of the file by themselves.
  The voices are in Lumean (Eleven v3), templates "Proofy Q-Day" and "Q-Day cast":

  | Who | Voice |
  | --- | --- |
  | Proofy | Golubhai - Desi Animated Villain (the one used on `/start`) |
  | MIMIC | Boggart |
  | Machine Q | Danny |
  | Grandma Rose | Grandma Oxley |
  | Callers | Brian Erwin, Liam Callahan, Jessica |

- **Sector 7**: `sector` in `config.js`. `goal` is the number of pixels and `opens` the day the door opens by itself; the server reads
  the same lines. `ready: true` lets people in once the door is open, `false` keeps it shut: then a finished picture says that
  the door is about to open. On a preview the episode can be started from the first screen.
- **Episode 2**: every word is at the top of `ep2.js`, the recordings are `assets/audio/qday/en/2a1.mp3` … `2l6.mp3`. If the words
  of a line change, record it again or take its id out of `voiced` at the end of the file: then it is babbled.
- **Games on the big screen and in the quests**: every game of the hub (`analytics/data/onchain.json`) is shown on the screen over the square,
  gets its own "game of the day" in turn and stands in the list under it. A game without a banner gets one made of its logo, a game without a
  website opens its page on X. `featured` in `config.js` gives one game the first place.
- **Change the music**: replace a file and set its loop in `TRACKS` at the top of `sound.js` (`a` and `b` are seconds, `n` the notes the taps play).
  `m_story` bunker, `m_city` square and menus, `m_mimic` MIMIC and the calls, `m_battle` night, `m_boss` Machine Q, `m_fever` fever,
  `m_dawn` a night that was saved, `m_lullaby` the ending.
- **Partner slot**: `featured: "<slug>"` in `config.js` puts that game first on the screen over the square and makes it the
  game of the day. Without it the game of the day rotates through the registry.
- **The list before the start** (switched off, `on: false`): `list` in `config.js`. With `on: true`, until `opens` the page on starknet-gaming.com shows the list instead of the game.
  With `early: "now"` the game opens for a person right after the last step: a name on X, a follow, a post with the ticket, the link to it.
  They get a number in the table, 100 sparks, a glow and, if they are among the first `gold`, a crown. Everybody else gets in at `opens`, then the list disappears by itself.
  A number in `early` means so many hours before `opens` instead; then there is a line, and every friend moves its owner `up` places.
  On any other address (a Vercel preview, localhost) the game is open; add `?list` to see the list. `on: false` opens the game for everybody at once.
  The whole list as a table for Excel or Google Sheets: `/api/qday?list=<QDAY_ADMIN>` (number, place, name on X, answer, link to the post, friends).
  The page checks that the link belongs to the same name and that the post is fresh; nobody reads X by machine, so look through the first posts by eye.
  A name belongs to whoever posts under it first. In another browser the same name and the link to the same post bring the ticket back (five browsers at most).
  In the last hour the page counts minutes, and at the appointed time it opens by itself.
  X allows asking for a follow and a post ([its rules](https://help.x.com/en/rules-and-policies/x-contest-rules)) but not for many copies of one text:
  that is why every ticket has its own number and one of five texts (`shList` in `text.js`).
- **Starknet L1 news**: the facts are in `DRILLS`, `QUIZ`, `FACTS` and `CALLS` in `text.js`, checked on December 17, 2026 against
  [starknet.io/L1](https://www.starknet.io/L1/) and [the code](https://github.com/starkware-libs/starknet-l1). The plans may change: when the testnet opens,
  move `l1.testnet` in `config.js` and read the texts again (above all "there is nothing to move yet").
- **A cup with a prize**: fill `cup` in `config.js` (name, prize, last day, link to the rules). It appears on the city screen and over the table
  and goes away by itself after the last day.
- **The hidden word**: `links.code` in `config.js` is the post with the riddle; empty it and the quest disappears. The word itself is kept as a number in
  `rules.js` (`WORDS`). For a new riddle put there the answer of
  `node -e "console.log(require('./qday/rules.js').hash('qday|' + 'NEWWORD'))"` (capital letters, no spaces) and change `BITS` in `game.js`,
  the row of dots on the title screen.
- **Numbers**: set `QDAY_ADMIN` in Vercel and open `/api/qday?stats=<password>`: visits, finished episodes, nights, shares and how
  many people pressed "I want this" on the pass and the packs, shared a picture, passed the drills or joined the list.
- **Remove a player**: see the list of Redis keys at the top of `api/qday.js`.

- **Database**: a player who keeps three nights a day costs about 95 Redis commands a day. The free Upstash plan (500,000 commands a month)
  is enough for about 170 such players a day; when it runs out, both this game and the `/start` table stop saving. The list is cheaper: about 10 commands
  for a visitor, about 30 for somebody who takes a place, 26 for all six drills. Pay-as-you-go is $0.20 per 100,000 commands, so a thousand player-days
  cost about 20 cents. Switch before a big announcement.
- **No signal**: what a player does without a connection is done on the screen at once and sent later; a night played without the server is kept in the
  browser and counted when the server answers.

Optional environment variables: `QDAY_SECRET` (signs tickets), `QDAY_ADMIN`, `QDAY_SEASON` (change it together with `season.id`).

## The winter tree (`/qday/tree/`)

A party for all of Starknet, until January 7, 2027: Christmas, New Year and a lot of silliness in one festive hall. The reason to come every day is **Proofy's safe**: there is STRK inside, he forgot the password, and seven words open it. Anybody can come in and shake the tree. Whoever connects a Starknet wallet hangs a ball with a name, a face and a greeting, looks for the words, sends cards and writes in the chat.

| File | What is in it |
| --- | --- |
| `qday/tree/index.html`, `tree.css`, `tree.js` | the page: profile, wallet door, panels, chat, countdown |
| `qday/tree/scene.js` | the picture: hall, tree in five ages, balls with people, safe, Proofy |
| `qday/tree/fun.js` | the 25 scenes that fall out of the tree, Santa, fireworks |
| `qday/tree/card.js`, `card.css` | the card: envelope, seal, design, melody, effect, what is inside; and the workshop |
| `qday/tree/globe.js` | the globe with the stories: who sent what to whom |
| `qday/tree/safe.js`, `safe.css` | Proofy's safe: the label, the panel, seven small games, the key, the evening when it opens |
| `qday/tree/year.js`, `days.js` | a year of a wallet as a tree of 365 lamps, and the first block of every day of 2026 |
| `qday/tree/wallet.js` | every Starknet wallet behind one door |
| `qday/tree/words.js` | every word in English, Ukrainian, Turkish and Spanish |
| `qday/tree/keeper/` | the owner's page: hide a line, take a ball off, ban a wallet, see the safe, the keys and the wallet of the winner |
| `api/tree.js`, `api/_safe.js`, `api/_sig.js`, `api/_clean.js` | the server, the safe, the hash that a wallet signs, the filter for names, greetings and chat |
| `qday/config.js`, block `tree` | dates, sizes of the tree, limits, designs, melodies, effects, coins |

**One variable has to be set for the safe: `QDAY_SAFE`** (Vercel, Settings, Environment Variables, Production). Without it the party works, but the safe only says that Proofy is still thinking. The page uses the same Redis as the game. Optional variables: `QDAY_ADMIN`, the password of `/qday/tree/keeper/`; `STARKNET_RPC_URL`, your own node instead of the public ones.

**The door.** The wallet signs words (SNIP-12), not a transaction: nothing can be spent with it. The server checks the signature on the chain (`is_valid_signature`) and gives a cookie for thirty days. A wallet that has never sent a transaction has no contract yet and cannot sign; the page says so.

**The safe.** Seven words, seven days, seven small games. All dates are UTC and stand in `tree.safe` of the config.

| Day | Opens | How to find the word |
| --- | --- | --- |
| 1 | Dec 25, 00:00 | guess how many days of 2026 the wallet was on Starknet; then the year lights up as a tree and can be shared as a picture |
| 2 | Dec 26, 16:00 | every ball on the tree hides letters: tap the balls of other people |
| 3 | Dec 27, 16:00 | count the ducks and the candy canes on a photo that is only on our X |
| 4 | Dec 28, 16:00 | make the cocoa by the recipe that is only in our Telegram |
| 5 | Dec 29, 16:00 | 30 seconds of catching coins; the fish is phishing |
| 6 | Dec 30, 16:00 | the star on the tree blinks in Morse code |
| 7 | Dec 31, 08:00 | everybody together: 7,777 shakes |

Earlier words stay open, so whoever comes later can catch up. Whoever has all seven puts them in order and gets a key. On **December 31, 17:00** the keys are tried, one of them opens the safe, and its owner gets everything that is inside.

*Which key fits.* The first block of Starknet after that minute decides: its hash divided by the number of keys, the remainder is the place of the key in the list (the keys go by the number of the ball). Nobody can know the hash before. The prize is sealed from the beginning: the page shows the SHA-256 of the note in the safe, and shows the note itself when the safe is open. If nobody has a key by that minute, the first one who gets a key opens the safe.

*What stays secret.* The prize, the words, the counts of the photo and the recipe are only in `QDAY_SAFE`, never in this repository. A word is sent to a person only after that person has found it. The line looks like this: `prize=100 STRK; password=seven words in the right order; words=the same seven words, day by day; photo=12,34; cocoa=five,things,in,this,order; salt=anything long`. Do not change it after the first word is out: the seal would change too.

*One person, one wallet.* A key needs a wallet with at least 3 transactions. The owner's page shows keys that came from one connection; extra ones can be taken off before the evening.

*The prize is sent by hand.* The site holds no coins. The owner's page shows the wallet of the winner; the promise on the page is one day.

*The year of a wallet* is counted by the page itself: it asks a public node for the number of transactions at the first block of every day (`starknet_getNonce`). The server believes nothing and checks six random days and the total. Transactions that an app pays for do not raise that number, so a wallet that only plays with Cartridge starts with one lamp. Others see only how many lamps a person has; the whole year is shown by a link only after its owner has pressed "Share".

*The name on top of the tree* belongs to the community whose people found the most words. At New Year it is written down and stays until the end.

**The tree** grows with every ball: 3, 10, 25, 45, 80 and 130 people bring garlands, candy canes, bows, gingerbread men, the star and a train (`tree.levels`).

**Cards.** To a person on the tree, to strangers, to an address, or as a link for anybody. Inside: words, any coin of Starknet or an NFT. A card with a gift is one transfer that the sender signs, straight from wallet to wallet; the server prepares it, the page checks it once more, and the card arrives when the receipt is on the chain. No coin and no private key is ever kept here. Cards by link carry only words. Free cards: 30 a day, 4 to the same person. To give coins to the community, send cards to strangers: 1, 3, 10 or 25 people in one signature, first those who got nothing today.

**The globe** shows balls and cards between countries. The words of a card are shown only when the sender leaves the tick on. Wallet addresses are never shown on the page; whoever gets a coin can see the sender on the chain, and the page says so.

**Order.** Names, greetings and cards go through the filter: no links, addresses, insults and scams; the chat is in English. Three reports hide a line, take away an uploaded photo or silence a sender of cards. A person can delete the ball and all the data on the page (My place → Delete my ball and data).

**The end.** When the party ends, episode 2 opens for everybody at that minute (`tree.key`), ten days before its own date.

**The two files in `tree/vendor/`** are built from npm packages with `esbuild --bundle --minify --format=iife`: `wallets.js` from `createStore` of `@starknet-io/get-starknet-discovery` 5 and `wallets` of `@starknet-io/get-starknet-wallets` 5, put into `window.StarknetWallets = { createStore, known }`; `cartridge.js` from the default export of `@cartridge/controller` 0.14.2, put into `window.CartridgeController`.

**The hello that a wallet signs** (`api/_sig.js`) has two forms. All wallets sign SNIP-12 revision 0. Cartridge signs revision 1 (`rev: 1` in `tree/wallet.js`): after a login it uses the key of its session, and its contract accepts such a signature only in revision 1. Do not bring Cartridge back to the old form, it answers "The signature did not fit" every time.

Look at the page without a server or a wallet: add `?demo=1` to the address. Links that help: `?c=ProjectName` fills in a project, `?b=12` opens ball No. 12, `?y=12` shows the year of its owner, `?card=…` opens a card.

## What is not real yet

- **Payments.** Nothing is charged. The shop opens after three nights and only counts who would buy. Paid things change looks, never the score.
- **Follow quests** (Telegram, YouTube) count when the link is opened. Telegram can be checked with a bot (`getChatMember`). Following on X gives nothing: the rules of X forbid rewards for it.
  Posting is asked for once, for the ticket of the list, and without X's API. Do not turn it into a daily task with points or money:
  since January 2026 X cuts off apps that pay for posts.
- **Saving looks to a Starknet wallet** is announced as an optional bonus and has no contract yet.

## Rights to the voices and the music

They were made in Lumean with ElevenLabs models. Lumean's terms (8.2, 8.3) allow commercial use, but only as far as Lumean itself holds the rights.
ElevenLabs' own music terms allow a game that has earned less than $500,000 in total from a developer whose games earned less than $1,000,000
in the last financial year; above that they ask for an enterprise plan. Before the game starts to earn, ask Lumean to confirm in writing
that its music may be used in a paid game.

- Lumean: https://lumean.app/terms
- ElevenLabs music terms, 4.7 and 4.8: https://elevenlabs.io/music-terms
