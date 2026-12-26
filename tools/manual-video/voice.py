"""대본의 모든 문장을 한국어 음성으로 만든다: python3 voice.py <나갈 폴더> [목소리]

pip install supertonic (모델은 Supertone/supertonic-3, 처음에 Hugging Face에서 받는다). 대본이 바뀐 문장만 새로 만든다.
"""
import hashlib
import json
import pathlib
import re
import subprocess
import sys

HERE = pathlib.Path(__file__).parent
LETTERS = {"FPV": "에프피브이", "GPS": "지피에스", "A": "에이", "B": "비", "D": "디", "E": "이", "F": "에프", "G": "지", "I": "아이", "K": "케이", "M": "엠", "P": "피", "S": "에스", "W": "더블유", "Z": "제트"}
DIGIT = "영일이삼사오육칠팔구"


def sino(n):
    if n == 0:
        return "영"
    out = ""
    for unit, name in ((1000, "천"), (100, "백"), (10, "십"), (1, "")):
        q, n = divmod(n, unit)
        if q:
            out += ("" if q == 1 and name else DIGIT[q]) + name
    return out


def spoken(t):
    """화면 글을 읽는 말로: 숫자는 한자어 수, 영문 글자는 소리로, 가운뎃점은 쉼으로"""
    t = re.sub(r"(\d+)\.(\d+)", lambda m: sino(int(m[1])) + "점" + "".join(DIGIT[int(c)] for c in m[2]) , t)
    t = re.sub(r"(\d+)", lambda m: sino(int(m[1])), t)
    t = t.replace("재선충병", "재선충 병")  # 붙여 쓰면 "재선 충병"으로 끊어 읽는다
    t = t.replace("E 키", "알파벳 E 키")  # "이 키"로만 읽으면 가리키는 말로 들린다
    t = re.sub(r"[A-Z]+", lambda m: LETTERS.get(m[0], m[0]), t)
    return re.sub(r"\s{2,}", " ", t.replace("·", ", "))


def lines():
    # 대본에서 마침표로 끝나는 큰따옴표 글은 모두 읽을 문장이다
    js = "const o=[];for(const f of process.argv.slice(1))for(const m of require('fs').readFileSync(f,'utf8').matchAll(/\"([^\"\\n]*[가-힣][^\"\\n]*[.?!])\"/g))o.push(m[1]);console.log(JSON.stringify([...new Set(o)]))"
    files = sorted(str(p) for p in (HERE / "scripts").glob("*.mjs"))
    return json.loads(subprocess.run(["node", "-e", js, *files], check=True, capture_output=True, text=True).stdout)


def main():
    out = pathlib.Path(sys.argv[1])
    name = sys.argv[2] if len(sys.argv) > 2 else "F1"
    out.mkdir(parents=True, exist_ok=True)
    from supertonic import TTS

    tts = TTS(auto_download=True)
    style = tts.get_voice_style(voice_name=name)
    table = {}
    for text in lines():
        say = spoken(text)
        f = f"{hashlib.sha1((name + say).encode()).hexdigest()[:12]}.wav"
        if not (out / f).exists():
            wav, _ = tts.synthesize(say, voice_style=style, lang="ko")
            tts.save_audio(wav, str(out / f))
        sec = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out / f)], check=True, capture_output=True, text=True).stdout)
        table[text] = {"file": f, "seconds": round(sec, 2), "spoken": say}
    (out / "voices.json").write_text(json.dumps(table, ensure_ascii=False, indent=1))
    print(len(table), "문장", round(sum(v["seconds"] for v in table.values())), "초")


main()
