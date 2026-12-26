"""찍은 화면과 자막 시간표를 1920x1080 mp4로 합친다.

python3 assemble.py <녹화 폴더> <나갈 폴더> <글꼴 폴더> [--voices voices.json]
제목 화면(4초) + 본편(아래 띠에 자막) + 마침 화면(3초), 자막 파일(.srt)도 함께 만든다.
"""
import argparse
import json
import pathlib
import subprocess

from PIL import Image, ImageDraw, ImageFont

W, H, BAND, FPS = 1920, 1080, 92, 30
INTRO, OUTRO = 4.0, 3.0


def run(cmd):
    subprocess.run(cmd, check=True)


def wrap(draw, text, font, width):
    """낱말 단위로 줄을 나눈다. 두 줄이면 길이가 비슷하게"""
    if draw.textlength(text, font=font) <= width:
        return [text]
    words, best = text.split(" "), None
    for i in range(1, len(words)):
        a, b = " ".join(words[:i]), " ".join(words[i:])
        w = max(draw.textlength(a, font=font), draw.textlength(b, font=font))
        if best is None or w < best[0]:
            best = (w, [a, b])
    return best[1]


def card(path, fonts, lines):
    im = Image.new("RGB", (W, H), "#10212f")
    d = ImageDraw.Draw(im)
    d.rectangle((0, H - 14, W, H), fill="#ffd23f")
    total = sum(s * 1.5 for _, s, _, _ in lines)
    y = (H - total) / 2
    for text, size, weight, color in lines:
        d.text((W / 2, y + size * 0.75), text, font=ImageFont.truetype(fonts / f"Pretendard-{weight}.otf", size), fill=color, anchor="mm")
        y += size * 1.5
    im.save(path)


def band(path, fonts, text):
    im = Image.new("RGB", (W, BAND), "#0b1620")
    d = ImageDraw.Draw(im)
    for size in (36, 32, 30, 28):
        f = ImageFont.truetype(fonts / "Pretendard-Medium.otf", size)
        rows = wrap(d, text, f, W - 90)
        if len(rows) * size * 1.3 <= BAND and all(d.textlength(r, font=f) <= W - 60 for r in rows):
            break
    for i, r in enumerate(rows):
        d.text((W / 2, BAND / 2 + (i - (len(rows) - 1) / 2) * size * 1.25), r, font=f, fill="white", anchor="mm")
    im.save(path)


def stamp(t):
    ms = round(t * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def concat(path, items):
    """[(시작, 파일)]과 전체 길이를 ffmpeg concat 목록으로"""
    out = ["ffconcat version 1.0"]
    for f, dur in items:
        out += [f"file '{f}'", f"duration {dur:.4f}"]
    out.append(f"file '{items[-1][0]}'")
    path.write_text("\n".join(out))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src", type=pathlib.Path)
    ap.add_argument("out", type=pathlib.Path)
    ap.add_argument("fonts", type=pathlib.Path)
    ap.add_argument("--voices", type=pathlib.Path)
    a = ap.parse_args()
    a.src, a.out = a.src.resolve(), a.out.resolve()
    a.out.mkdir(parents=True, exist_ok=True)
    t = json.loads((a.src / "timeline.json").read_text())
    voices = json.loads(a.voices.read_text()) if a.voices else {}
    total = t["total"]
    fr = sorted(t["frames"])
    fr = [(0.0, fr[0][1])] + [x for x in fr if x[0] > 0]
    ends = [x[0] for x in fr[1:]] + [total]
    concat(a.src / "frames.txt", [(f, max(0.0, e - s)) for (s, f), e in zip(fr, ends)])
    # 자막 띠
    band(a.src / "b_none.png", a.fonts, " ")
    items, at = [], 0.0
    for i, c in enumerate(t["cues"]):
        nxt = t["cues"][i + 1]["at"] if i + 1 < len(t["cues"]) else total
        end = min(nxt, c["at"] + max(c["len"] + 0.4, c.get("end", 0) - c["at"]))
        band(a.src / f"b{i:02}.png", a.fonts, c["text"])
        if c["at"] > at + 0.02:
            items.append(("b_none.png", c["at"] - at))
        items.append((f"b{i:02}.png", end - c["at"]))
        at = end
    if total > at + 0.02:
        items.append(("b_none.png", total - at))
    concat(a.src / "bands.txt", items)
    card(a.src / "intro.png", a.fonts, [("DU 에어로캠퍼스 매뉴얼", 44, "Medium", "#9fc3dd"), (t["title"], 120, "Bold", "white"), (t["subtitle"], 52, "Medium", "#ffd23f")])
    ai = [("음성은 인공지능으로 만들었습니다.", 34, "Regular", "#9fc3dd")] if voices else []
    card(a.src / "outro.png", a.fonts, [(t["title"], 84, "Bold", "white"), ("이제 직접 연습해 보세요", 52, "Medium", "#ffd23f"), ("교육용 시뮬레이터입니다. 실제 비행은 법과 안전 수칙을 지켜 주세요.", 34, "Regular", "#9fc3dd"), *ai])
    (a.out / f"{t['id']}.srt").write_text(
        "\n".join(f"{i + 1}\n{stamp(INTRO + c['at'])} --> {stamp(INTRO + min(c.get('end', c['at'] + c['len']), c['at'] + c['len'] + 1))}\n{c['text']}\n" for i, c in enumerate(t["cues"])),
    )
    length = INTRO + total + OUTRO
    inp = ["-f", "concat", "-safe", "0", "-i", a.src / "frames.txt", "-f", "concat", "-safe", "0", "-i", a.src / "bands.txt"]
    inp += ["-loop", "1", "-t", INTRO, "-i", a.src / "intro.png", "-loop", "1", "-t", OUTRO, "-i", a.src / "outro.png"]
    fc = (
        f"[0:v]fps={FPS},scale={W}:{H - BAND}:flags=lanczos,setsar=1,trim=0:{total:.3f},pad={W}:{H}:0:0[m];"
        f"[1:v]fps={FPS},setsar=1,trim=0:{total:.3f}[b];[m][b]overlay=0:{H - BAND}:shortest=0,format=yuv420p[body];"
        f"[2:v]fps={FPS},setsar=1,format=yuv420p,fade=out:st={INTRO - 0.4}:d=0.4[i];"
        f"[3:v]fps={FPS},setsar=1,format=yuv420p,fade=in:d=0.4[o];[i][body][o]concat=n=3:v=1[v]"
    )
    maps = ["-map", "[v]"]
    if voices and (miss := [c["text"] for c in t["cues"] if c["text"] not in voices]):
        raise SystemExit("음성이 없는 문장(voice.py를 다시 돌리세요):\n" + "\n".join(miss))
    said = [(c, voices[c["text"]]) for c in t["cues"] if c["text"] in voices]
    if said:
        for _, v in said:
            inp += ["-i", a.voices.parent / v["file"]]
        n = 4
        parts = [f"[{n + k}:a]aresample=48000,adelay={round((INTRO + c['at'] + 0.1) * 1000)}:all=1[s{k}]" for k, (c, _) in enumerate(said)]
        fc += ";" + ";".join(parts) + ";" + "".join(f"[s{k}]" for k in range(len(said)))
        fc += f"amix=inputs={len(said)}:normalize=0,apad,atrim=0:{length:.3f},loudnorm=I=-17:TP=-1.5[a]"
        maps += ["-map", "[a]", "-c:a", "aac", "-b:a", "128k", "-ar", "48000"]
    run([str(x) for x in ["ffmpeg", "-v", "error", "-y", *inp, "-filter_complex", fc, *maps, "-t", f"{length:.3f}", "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-g", "60", "-movflags", "+faststart", a.out / f"{t['id']}.mp4"]])
    print(t["id"], f"{length:.0f}초", f"{(a.out / (t['id'] + '.mp4')).stat().st_size / 1e6:.1f}MB")


main()
