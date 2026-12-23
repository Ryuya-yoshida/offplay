import json, math, os, re, shutil, sys, uuid
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

LIMIT = 500 * 1024**2
class OffplayError(ValueError): pass
def canonical(value):
    u = urlsplit(value.strip())
    if u.scheme != "https" or u.username or u.password or u.port or u.fragment:
        raise OffplayError("URLが正しくありません")
    host = u.hostname
    if host == "youtu.be":
        ident = u.path.strip("/")
    elif host in ("youtube.com", "www.youtube.com", "m.youtube.com"):
        if u.path == "/watch":
            ident = parse_qs(u.query).get("v", [""])[0]
        elif u.path.startswith("/shorts/"):
            ident = u.path.split("/")[2]
        else:
            raise OffplayError("単一動画のURLが必要です")
    else:
        raise OffplayError("YouTubeのURLが必要です")
    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", ident):
        raise OffplayError("動画IDが正しくありません")
    return "https://www.youtube.com/watch?v=" + ident

class Quiet:
    def debug(self, msg): pass
    def warning(self, msg): pass
    def error(self, msg): pass

def positive(x):
    try:
        n = float(x)
        return n if math.isfinite(n) and n > 0 else None
    except (ValueError, TypeError):
        return None

def download(work, mode):
    import yt_dlp
    if mode == "clipboard":
        raw = (work / "url.txt").read_text(encoding="utf-8")
        (work / "url.txt").unlink()
        print("保存許可済みの動画のみ対象。接続先にはIPアドレス等が伝わります。", flush=True)
    else:
        raw = input("保存許可済みのYouTube動画URL: ")
        if input("通信・保存を許可しますか？ YES: ").strip() != "YES":
            raise OffplayError("中止しました")
    url = canonical(raw)
    del raw
    sizes = 0
    expected = None
    for kind, selector in (
        ("video", "b[ext=mp4][vcodec^=avc1][height<=720]/b[ext=mp4][vcodec^=avc1][width<=720]/bv[ext=mp4][vcodec^=avc1][height<=720]/bv[ext=mp4][vcodec^=avc1][width<=720]/b[height<=720]/b[width<=720]/bv[height<=720]/bv[width<=720]"),
        ("audio", "ba[ext=m4a]/ba"),
    ):
        print(("映像" if kind == "video" else "音声") + "を取得中…", flush=True)
        def progress(d):
            n = d.get("downloaded_bytes") or 0
            if sizes + n > LIMIT:
                raise OffplayError("取得容量上限（500MiB）に到達")
        def filter_video(info, *, incomplete=False):
            if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
                return "ライブ配信は対象外"
            if info.get("availability") in ("private", "needs_auth", "subscriber_only", "premium_only"):
                return "認証または限定公開の動画は対象外"
            if info.get("has_drm") is True:
                return "保護された動画は対象外"
            return None
        options = dict(format=selector, outtmpl=str(work / (kind + ".%(ext)s")),
            noplaylist=True, quiet=True, no_warnings=True, logger=Quiet(),
            cachedir=False, cookiefile=None, cookiesfrombrowser=None, usenetrc=False,
            username=None, password=None, remote_components=set(), socket_timeout=20,
            retries=0, fragment_retries=0, extractor_retries=0, skip_unavailable_fragments=False,
            fixup="never", max_filesize=LIMIT - sizes, progress_hooks=[progress],
            match_filter=filter_video, writeinfojson=False, writethumbnail=False,
            writesubtitles=False, continuedl=False, nopart=False, overwrites=False)
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=True)
            if not isinstance(info, dict) or info.get("_type") in ("playlist","multi_video"):
                raise OffplayError("単一動画を取得できませんでした")
            duration = positive(info.get("duration"))
            if duration is None:
                raise OffplayError("元動画の長さを確認できません")
            if expected is None:
                expected = duration
            elif abs(duration - expected) > 2:
                raise OffplayError("映像と音声の元動画の長さが一致しません")
            path = Path(ydl.prepare_filename(info))
        if not path.is_file() or path.stat().st_size <= 0 or list(work.glob(kind + ".*.part*")) or list(work.glob(kind + ".*.ytdl")):
            raise OffplayError("取得が完了していません")
        sizes += path.stat().st_size
        if sizes > LIMIT:
            raise OffplayError("取得容量上限（500MiB）に到達")
        path.rename(work / (kind + ".input"))
        if kind == "video" and info.get("acodec") not in (None, "none", ""):
            # A combined format already contains the audio; do not contact the service twice.
            try:
                os.link(work / "video.input", work / "audio.input")
            except OSError:
                shutil.copyfile(work / "video.input", work / "audio.input")
            print("映像・音声一体型を取得しました。音声の再取得は不要です。", flush=True)
            break
    title = info.get("title") or "動画"
    title = re.sub(r'[\\/:*?"<>|\x00-\x1f\x7f]', "_", title).strip(" .")[:80] or "動画"
    title = title.encode("utf-8")[:180].decode("utf-8", errors="ignore").strip(" .") or "動画"
    (work / "metadata.json").write_text(json.dumps({"duration":expected,"title":title}, ensure_ascii=False), encoding="utf-8")
    print("映像・音声のファイル取得完了。完全性を確認します。", flush=True)

def read_probe(path, kind, expected):
    x = json.loads(path.read_text())
    streams = [s for s in x.get("streams", []) if s.get("codec_type") == kind]
    if not streams:
        raise OffplayError("必要な" + kind + "ストリームがありません")
    s = streams[0]
    duration = positive(s.get("duration")) or positive(x.get("format",{}).get("duration"))
    if duration is None or abs(duration - expected) > 2.0:
        raise OffplayError("動画全編の長さを確認できません。途中データは保存しません。")
    return s

def verify(work, stage, root=None):
    meta = json.loads((work/"metadata.json").read_text())
    duration = float(meta["duration"])
    if stage == "inputs":
        v = read_probe(work/"video.json", "video", duration)
        read_probe(work/"audio.json", "audio", duration)
        print("copy" if v.get("codec_name") == "h264" and v.get("pix_fmt") in ("yuv420p","yuvj420p") else "encode")
    else:
        v = read_probe(work/"final.json", "video", duration)
        a = read_probe(work/"final.json", "audio", duration)
        if v.get("codec_name") != "h264" or a.get("codec_name") != "aac":
            raise OffplayError("出力形式を確認できません")
        dst = root / (meta["title"] + "-" + uuid.uuid4().hex[:8] + ".mp4")
        (work/"final.mp4").rename(dst)
        print("保存完了: " + dst.name + " / " + str(round(duration)) + "秒")

def main():
    action, work = sys.argv[1], Path(sys.argv[2])
    if action == "download":
        download(work, sys.argv[3])
    elif action == "inputs":
        verify(work, "inputs")
    elif action == "finish":
        verify(work, "finish", Path(sys.argv[3]))
    else:
        raise OffplayError("不明な処理")
if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("中止しました", file=sys.stderr); sys.exit(1)
    except Exception as exc:
        msg = str(exc)
        if isinstance(exc, OffplayError):
            print(msg, file=sys.stderr)
        elif any(s in msg.lower() for s in ("403", "429", "401", "sign in", "login", "members-only", "private video", "not available in your country", "drm")):
            print("配信元のアクセス制限がありました。再試行せず終了します。", file=sys.stderr)
        elif "requested format" in msg.lower() or "no video formats" in msg.lower():
            print("利用可能な映像・音声形式が見つかりません。", file=sys.stderr)
        elif isinstance(exc, ModuleNotFoundError) and exc.name == "yt_dlp":
            print("yt-dlpが未インストールです。", file=sys.stderr)
        else:
            print("取得またはファイル検証に失敗しました。URLなどの詳細は表示しません。", file=sys.stderr)
        sys.exit(1)
