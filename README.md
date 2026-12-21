# You vs Magnus

A chess game against a stronger local search bot branded as "Magnus Carlsen".

## Features
- Bot evaluates every legal move and chooses the top-scoring reply
- Deeper local search than the original low-rated/random bot
- Every move you make is Brilliant (!!), with your sound and a small badge
- Drag animation, sliding pieces, premoves, wooden board
- Game-over popup; if you win, the review is all brilliant
- Move and capture sounds, legal move dots, check, castling, en passant, promotion
- Evaluation bar, captured pieces, move list, play as White or Black
- Game review: brilliant moves, accuracy, estimated game rating, advantage graph

## Deploy on Vercel
1. Upload these 4 files to the root of a GitHub repository.
2. On vercel.com: Add New > Project, then import the repository.
3. Framework preset: Other. No build command. Press Deploy.

You can also open `index.html` in a browser to play locally.

## Settings
At the top of `script.js`: `PLAYER_NAME`, `START_ELO`, `MAX_ELO`, `BOT_DELAY`.

## Credits
Unofficial fan project, not affiliated with Magnus Carlsen or Chess.com.
Pieces: Cburnett and Rfc1394, modified by shaack (CC BY-SA 3.0). Rules: chess.js (BSD-2-Clause).
Sounds and images were supplied by the project owner.


Strength note: this bundled JavaScript engine is a lightweight search engine, not Stockfish and not a verified 2800-Elo engine. It is stronger and more consistent than the original random/low-depth bot, but true grandmaster-strength play requires integrating Stockfish or another tournament-grade engine.
