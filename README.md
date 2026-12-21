# You vs Magnus

A chess game against a very low rated, adapting "Magnus Carlsen" bot.

## Features
- Magnus starts at rating 1 and adapts after each of your moves (maximum 400)
- Every move you make is Brilliant (!!), with your sound and badge
- Move and capture sounds, legal move dots, check, castling, en passant, promotion
- Evaluation bar, captured pieces, move list, play as White or Black
- Game review: brilliant moves, accuracy, estimated game rating, advantage graph

## Deploy on Vercel
1. Upload these 4 files to the root of a GitHub repository.
2. On vercel.com: Add New > Project, then import the repository.
3. Framework preset: Other. No build command. Press Deploy.

You can also open `index.html` in a browser to play locally.

## Settings
At the top of `script.js`: `START_ELO`, `MAX_ELO`, `BOT_DELAY`.

## Credits
Unofficial fan project, not affiliated with Magnus Carlsen or Chess.com.
Pieces: Cburnett and Rfc1394, modified by shaack (CC BY-SA 3.0). Rules: chess.js (BSD-2-Clause).
Sounds and images were supplied by the project owner.
