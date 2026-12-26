# 매뉴얼 동영상 만들기

실제 앱을 대본대로 조작하면서 화면을 찍고, 한국어 음성과 자막을 붙여 mp4로 만든다.
대본은 `scripts/`에 과정마다 하나씩 있다: `exam1` `spray` `forest` `fpv` `search` `recon` `inspect` `builder`.
화면이나 버튼 이름이 바뀌면 대본의 해당 줄을 수정하고 그 편만 다시 찍는다.

## 준비

- `web/`에서 `npm ci && npm run build`를 하고, 빌드한 사이트를 띄운다.
- `pip install supertonic pillow`, `ffmpeg`, Pretendard OTF 글꼴 폴더(`npm pack pretendard`로 받으면 `dist/public/static`)

## 순서

```bash
(cd web && npx vite preview --port 4180 --strictPort)
```

```bash
cd tools/manual-video
node record.mjs recon /tmp/dry --dry && ./review.sh /tmp/dry/recon   # 장면만 빠르게 확인(sheet.jpg)
python3 voice.py /tmp/voice                                          # 문장마다 음성 만들기
node record.mjs recon /tmp/rec --voices=/tmp/voice/voices.json       # 녹화(영상 1초에 실제 6초)
python3 assemble.py /tmp/rec/recon /tmp/out <글꼴 폴더> --voices /tmp/voice/voices.json
```

음성 길이에 맞춰 장면을 기다리므로, 음성을 먼저 만들고 녹화한다. 대본에서 큰따옴표로 쓰고 마침표로 끝낸 글이 자막이자 읽을 문장이다.

음성은 [Supertonic 3](https://huggingface.co/Supertone/supertonic-3)로 만든다(OpenRAIL 사용 조건: 기계가 만든 음성임을 밝혀야 하므로 마침 화면에 적는다). 숫자와 영문 글자를 어떻게 읽을지는 `voice.py`의 `spoken`에서 정한다.

동영상과 녹화 파일은 크기 때문에 저장소에 넣지 않는다.
