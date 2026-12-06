#!/usr/bin/env python3
"""
build-persona-images.py — 13종 성향 삽화 → public/personas → PDF base64 재생성

용도
  1) public/personas/{key 소문자}.png (512×512, 팔레트 256색 PNG) 을 만든다.
     - 원본(SD 만화풍 PNG)을 --src-dir 에서 찾아 key 소문자 이름으로 리사이즈해 저장한다.
     (2026-12-06: 기본 8 + 경고 4 + 스페셜 기업가 = 13종)
  2) src/components/pdf/personaImages.js 의 PERSONA_IMAGE_DATA 를
     public/personas PNG 를 160×160 JPEG(q82) 로 줄인 base64 로 다시 채운다.
     (매칭 로직 EN_TO_KEY / KR_TO_KEY / getPersonaCardImage 는 그대로 둔다.)

실행
  python3 scripts/build-persona-images.py            # public/personas → personaImages.js
  python3 scripts/build-persona-images.py --src-dir ../../downloads --map sd_map.json

  --src-dir / --map 을 주면 그 폴더의 원본 파일을 key 별로 512×512 PNG 로 굽는다.
  map 파일은 {"key": "파일명.png", ...} 형태.
"""
import argparse
import base64
import io
import json
import os
import re
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PERSONAS_PY = os.path.join(ROOT, "src/components/pdf/personaDiagnosis.js")
IMAGES_JS = os.path.join(ROOT, "src/components/pdf/personaImages.js")
PNG_DIR = os.path.join(ROOT, "public/personas")

PNG_SIZE = 512
PDF_SIZE = 160
PDF_QUALITY = 82


def persona_order():
    """personaDiagnosis.js 의 PERSONAS 선언 순서대로 (key, 한글명, 영문명)을 읽는다."""
    src = open(PERSONAS_PY, encoding="utf-8").read()
    block = src.split("export const PERSONAS = {", 1)[1]
    items = []
    for m in re.finditer(
        r"key:\s*'([A-Z_]+)',\s*\n\s*name:\s*'([^']+)',\s*\n\s*nameEn:\s*'([^']+)'", block
    ):
        items.append((m.group(1), m.group(2), m.group(3)))
    if len(items) != 13:
        sys.exit(f"성향 13종을 읽지 못했습니다 (읽은 수: {len(items)})")
    return items


def bake_pngs(src_dir, mapping):
    for key, filename in mapping.items():
        src = os.path.join(src_dir, filename)
        if not os.path.isfile(src):
            sys.exit(f"원본 없음: {src}")
        im = Image.open(src).convert("RGB").resize((PNG_SIZE, PNG_SIZE), Image.LANCZOS)
        # 만화풍 단색 배경은 팔레트 256색으로 줄여도 눈에 띄지 않고 용량이 절반 이하가 된다.
        im = im.quantize(colors=256, method=Image.MEDIANCUT, dither=Image.NONE)
        out = os.path.join(PNG_DIR, f"{key.lower()}.png")
        im.save(out, optimize=True)
        print(f"  png {key:24s} {os.path.getsize(out) // 1024:4d} KB")


def jpeg_data_uri(path):
    im = Image.open(path).convert("RGB")
    im = im.resize((PDF_SIZE, PDF_SIZE), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=PDF_QUALITY, optimize=True, progressive=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}", len(buf.getvalue())


def rebuild_js(order):
    entries = []
    total = 0
    for key, name, name_en in order:
        png = os.path.join(PNG_DIR, f"{key.lower()}.png")
        if not os.path.isfile(png):
            sys.exit(f"PNG 없음: {png}")
        uri, size = jpeg_data_uri(png)
        total += size
        entries.append(f'  // {key} — {name} ({name_en})\n  {key}: "{uri}",')
        print(f"  pdf {key:24s} {size / 1024:5.1f} KB")

    header = f"""/**
 * personaImages.js (v5 - 13종 SD 만화풍)
 *
 * 13 페르소나(기본 8 + 경고 4 + 스페셜 기업가 1) 캐릭터 삽화를 PDF에 그대로 넣기 위한 base64 모음.
 *  - 원본: public/personas/{{key}}.png (512×512, 팔레트 PNG)
 *  - 이 파일은 그 PNG를 {PDF_SIZE}×{PDF_SIZE} JPEG(q{PDF_QUALITY})로 줄여 담는다. (장당 약 {min(6, total // 12 // 1024) or 6}~{max(7, max(1, total // 12 // 1024) + 4)}KB)
 *  - 생성: `python3 scripts/build-persona-images.py` (직접 손으로 고치지 말 것)
 *  - 2026-12-06 케빈 님 승인 그림체: 귀여운 SD(데포르메) 만화풍, 2.5등신,
 *    파스텔 단색 배경, 둥근 외곽선 + 셀 채색, 글자·숫자 없음.
 *
 * 매칭 키 (4단계 폴백):
 *   1. personaInfo.key       (예: "MASTER_ARCHITECT")
 *   2. personaInfo.nameEn    (예: "Master Architect")
 *   3. nameEn 정규화 매칭     (대소문자/공백/하이픈 무시)
 *   4. personaInfo.name      (한글명 fallback)
 */

const PERSONA_IMAGE_DATA = {{
"""
    tail_marker = "\n};\n\n// 영문명 → key"
    js = open(IMAGES_JS, encoding="utf-8").read()
    if tail_marker not in js:
        sys.exit("personaImages.js 구조가 예상과 다릅니다 (매칭 로직 블록을 찾지 못함)")
    tail = js[js.index(tail_marker):]
    contents = header + "\n".join(entries) + tail
    with open(IMAGES_JS, "w", encoding="utf-8") as f:
        f.write(contents)
    print(f"\npersonaImages.js 재생성 완료 — PDF 삽화 {len(entries)}장 {total / 1024:.0f} KB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src-dir", help="512 PNG 로 구울 원본 PNG 폴더")
    ap.add_argument("--map", help='{"key": "원본파일명"} JSON 경로')
    args = ap.parse_args()

    order = persona_order()
    if args.src_dir:
        if not args.map:
            sys.exit("--src-dir 을 쓰려면 --map 이 필요합니다")
        mapping = json.load(open(args.map, encoding="utf-8"))
        print(f"[1] 512×512 PNG 생성 → public/personas")
        bake_pngs(args.src_dir, mapping)
    else:
        for key, _, _ in order:
            if not os.path.isfile(os.path.join(PNG_DIR, f"{key.lower()}.png")):
                sys.exit(f"PNG 없음: public/personas/{key.lower()}.png")

    print("[2] personaImages.js 재생성")
    rebuild_js(order)


if __name__ == "__main__":
    main()
