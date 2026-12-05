# Football OTG

A fast, clean **4v4 vertical top-down football** game you can play right in your browser—offline against AI or **1v1 online** with a friend using a room code.

## Features

- **4v4 Arcade Action**: 3 outfield players + 1 goalkeeper per side on a vertical pitch.
- **Calm, Tactile Controls**: Move with **Mouse Follow** or **`WASD`**, switch with **`Shift` / Click**, pass with **Left-Click / Arrows**, shoot with **`Space` / Right-Click / 2× Arrow**, and lunge-tackle with **`Space`** off the ball.
- **Real Football Rules**: Offside detection with free kicks, loser's center kickoff after every goal, diving goalkeepers, and goalpost physics.
- **Interactive First-Time Tutorial**: Step-by-step live practice pitch teaching every control.
- **Free Real-Time 1v1 Online (WebRTC)**: Host or join a match with a 4-digit `OTG-XXXX` room code using PeerJS—no account or backend server required.
- **Zero Dependencies / Offline Ready**: Pure HTML5 Canvas, CSS, JavaScript, and synthesized Web Audio SFX.

## Controls

| Action | Input |
| :--- | :--- |
| Move & Dribble | `Mouse` (when Mouse Follow is ON) or `W` `A` `S` `D` |
| Switch Player | `Shift` (nearest to ball) or `Left-Click` teammate off-ball |
| Pass | `Left-Click` toward cursor or single-tap `Arrow` key |
| Shoot | `Space`, `Right-Click`, or double-tap `Arrow` key |
| Tackle / Lunge | `Space` or `Right-Click` while off the ball |

## Run Locally

Open `index.html` directly in any modern browser, or serve the folder with any static HTTP server:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Creator (`@jenishdotone`)

- **Main Page**: [jenishestmoizavut.github.io/jenish.one](https://jenishestmoizavut.github.io/jenish.one/)
- **GitHub**: [@jenishestmoizavut](https://github.com/jenishestmoizavut)
- **Instagram**: [@jenishdotone](https://instagram.com/jenishdotone)
