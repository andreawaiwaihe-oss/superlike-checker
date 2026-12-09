"""Run: python3 check_superlike.py [UID-list.txt]
Provide a Charles HAR export locally when prompted. No third-party packages.
"""
import csv
import http.client
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

HOST = "api.weibo.cn"
ENDPOINT = "/2/shproxy/chaohua/icon/detail"
TARGETS = {"吴磊": "1008086de98a1a1a398df9761c706bfaac6b00",
           "张奕然": "100808db807a7a7c131532c93920af92091f0e"}


def request_template(path):
    entries = json.loads(path.read_text(encoding="utf-8-sig"))["log"]["entries"]
    for entry in reversed(entries):
        request = entry["request"]
        url = urlsplit(request["url"])
        query = parse_qs(url.query)
        if (request["method"] == "GET" and url.scheme == "https"
                and url.netloc == HOST and url.path == ENDPOINT
                and query.get("union_id") == ["chao_like"]
                and len(query.get("blogger_uid", [])) == 1):
            headers = {item["name"]: item["value"] for item in request["headers"]
                       if not item["name"].startswith(":") and item["name"].lower()
                       not in {"host", "accept-encoding", "content-length", "connection",
                               "transfer-encoding", "proxy-authorization"}}
            headers["Accept-Encoding"] = "identity"
            if not any(key.lower() in {"authorization", "cookie"} for key in headers):
                raise ValueError("HAR 缺少授权请求头")
            return url.query, headers
    raise ValueError("HAR 里没有找到超like detail 请求")


def classify(data, uid):
    if data.get("union_id") != "chao_like":
        raise ValueError("响应不是超like")
    share = data.get("share_info") or {}
    qrcode = share.get("share_qrcode") or ""
    embedded = parse_qs(urlsplit(qrcode).query).get("data", [""])[0]
    returned_uid = parse_qs(urlsplit(unquote(embedded)).query).get("blogger_uid", [])
    if returned_uid != [uid]:
        raise ValueError("响应中的账号 UID 无法核对")
    section = data.get("show_sg_info") or {}
    entries = section.get("sg_list")
    if (not isinstance(entries, list) or
            any(not isinstance(item, dict) or not item.get("name") for item in entries)):
        raise ValueError("响应缺少可读的超话名单")
    gated = section.get("show_all_switch") and not section.get("all_switch_status")
    visible = [item for item in entries if item.get("is_show") is not False]
    incomplete = gated or len(visible) != len(entries)
    results = [
        "已点亮" if any(item.get("page_id") == page_id or
                      (not item.get("page_id") and item["name"].strip() == name)
                      for item in visible)
        else "无法确认" if incomplete else "未找到"
        for name, page_id in TARGETS.items()
    ]
    return [share.get("user_name", ""), *results, "名单可能未显示完整" if incomplete else ""]


def fetch(query, headers, uid):
    query = re.sub(r"(^|&)blogger_uid=[^&]*", lambda match: match[1] + "blogger_uid=" + uid, query)
    connection = http.client.HTTPSConnection(HOST, timeout=15)
    try:
        connection.request("GET", ENDPOINT + "?" + query, headers=headers)
        response = connection.getresponse()
        if response.status != 200:
            return None, response.status
        return json.loads(response.read()), response.status
    finally:
        connection.close()


def main():
    if len(sys.argv) > 2:
        raise SystemExit("用法：python3 check_superlike.py [账号清单.txt]")
    if len(sys.argv) == 2:
        lines = Path(sys.argv[1]).read_text(encoding="utf-8-sig").splitlines()
    else:
        lines = ["4069568559", "9058485012"]
    uids = []
    for line in lines:
        if not line.strip():
            continue
        match = re.fullmatch(r"(?:https?://(?:www\.|m\.)?weibo\.com/u/)?([0-9]+)(?:/)?",
                             line.strip())
        if not match:
            raise SystemExit("账号清单每行须为 UID 或 weibo.com/u/UID 主页链接。")
        if match[1] not in uids:
            uids.append(match[1])
    if not uids:
        raise SystemExit("账号清单为空。")
    path = Path(input("Charles HAR 文件路径（拖进终端再回车）：")
                .strip().strip("'\"").replace("\\ ", " ")).expanduser()
    try:
        query, headers = request_template(path)
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise SystemExit("无法读取请求模板：" + (str(error) if type(error) is ValueError
                                               else type(error).__name__))
    output = Path(f"superlike_{time.strftime('%Y%m%d_%H%M%S')}.csv")
    with output.open("x", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["UID", "微博昵称", *TARGETS, "备注"])
        for index, uid in enumerate(uids):
            status = 0
            try:
                data, status = fetch(query, headers, uid)
                result = classify(data, uid) if status == 200 else [
                    "", "无法确认", "无法确认", f"HTTP {status}"]
            except (OSError, http.client.HTTPException, ValueError, AttributeError) as error:
                reason = str(error) if type(error) is ValueError else type(error).__name__
                result = ["", "无法确认", "无法确认", reason]
            writer.writerow([uid, *result])
            file.flush()
            print(uid, *result[1:], flush=True)
            if status in {401, 403, 429}:
                writer.writerows([pending, "", "未查询", "未查询", "请求已停止"]
                                 for pending in uids[index + 1:])
                break
            if index + 1 < len(uids):
                time.sleep(1.5)
    print("结果文件：", output.resolve())


if __name__ == "__main__":
    main()
