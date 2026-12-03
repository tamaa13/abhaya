# Finds phrases in whisper.cpp word-level transcripts (-ml 1 -oj), joining sub-word tokens, and prints each match
# with its context and the start time of the match.
#   python3 film/tools/find.py <words.json> [regex]
import json, re, sys

j = json.load(open(sys.argv[1]))
pat = sys.argv[2] if len(sys.argv) > 2 else r"19 billion|\$19|liquidat\w*|largest|biggest|history|leverage\w*|wiped|bounced|came back|record"
toks = [(s["offsets"]["from"] / 1000, s["text"]) for s in j["transcription"]]
text, starts = "", []
for a, t in toks:
    starts.append((len(text), a))
    text += t


def at(pos):
    best = 0.0
    for p, a in starts:
        if p <= pos:
            best = a
        else:
            break
    return best


seen = -999
for m in re.finditer(pat, text, re.I):
    t = at(m.start())
    if t - seen < 6:
        continue
    seen = t
    s, e = max(0, m.start() - 110), min(len(text), m.end() + 110)
    print(f"{t:7.2f} ...{text[s:e].strip()}...".replace("\n", " ")[:250])
