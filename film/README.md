# The pitch film

A self-playing HTML film (`player/`): one timeline (`player/timeline.json`), every figure from the engine's evidence
(`player/data.json`), one pre-rendered soundtrack as the clock. Reviewed by playback, on a phone; rendered to video
only when Tama says final. `STORYBOARD.md` is the plan, `CLAIMS.md` the source of every line, `CREDITS.md` every clip
and sound.

## Build the media (into `player/media/`, not committed)

```bash
cd web && pnpm exec tsx ../film/tools/data.ts ../film/player/data.json      # the figures, from the evidence
python3 film/capture/capture.py <profile-dir> film/clips/captures            # product captures, production devnet, muted
python3 film/audio/score.py --check                                          # the soundtrack -> player/media/track.m4a
```

The news clips and the wall come from the sources in `CREDITS.md`, cut with ffmpeg at the seconds listed there (black
and white, H.264, no sound in the picture: their sound is mixed into the soundtrack). `film/clips/` holds the
downloads and is not committed.

## Review

Serve `player/` over http (any static server) and open it: one tap "Play with sound". Space plays and pauses, the
arrows step a second (shift: five), C lists the scenes, `?t=SECONDS` opens paused on that second. On a phone it plays
letterboxed in portrait; Full screen or turning the phone fills the screen.

Nothing is played on the build machine: the soundtrack is checked by analysis (`score.py --check`: loudness per
section, true peak, a spectrogram) and the picture by paused frames (`capture/frames.py`).
