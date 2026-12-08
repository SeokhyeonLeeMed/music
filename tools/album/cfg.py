"""설정(앨범 목록·재즈 곡·사이트 옮기기 규칙)은 private/album_config.json — 공개 저장소에 곡 목록이 드러나지 않게 git 밖에 둔다."""
import json
import os

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'private', 'album_config.json')


def load():
    return json.load(open(PATH, encoding='utf-8'))
