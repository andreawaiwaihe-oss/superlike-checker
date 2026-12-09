"""Run locally: python3 make_netlify_config.py /path/to/request.har | pbcopy"""
import json
import sys
from pathlib import Path
from check_superlike import request_template

query, headers = request_template(Path(sys.argv[1]))
print(json.dumps({"query": query, "headers": headers}, ensure_ascii=True))
