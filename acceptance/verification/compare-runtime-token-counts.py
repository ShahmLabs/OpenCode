"""Compare synthetic tokenizer probes with the live gateway's raw input counts.

Name: compare-runtime-token-counts.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: runtime token counts inputs and pinned reference data
Outputs: compare runtime token counts results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Reads model artifacts and reports comparison results.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import hashlib
import json
import unicodedata
from importlib.metadata import version
from pathlib import Path
from runpy import run_path
from urllib.request import ProxyHandler, Request, build_opener, urlopen

import tokenizers
from jinja2.sandbox import ImmutableSandboxedEnvironment

CHECKPOINT = run_path(str(Path(__file__).with_name('compare-checkpoint-tokenizer.py')))
SOURCE = CHECKPOINT['SOURCE']
MAX_SOURCE_BYTES = CHECKPOINT['MAX_SOURCE_BYTES']
SOURCE_SHA256 = '87a7830d63fcf43bf241c3c5242e96e62dd3fdc29224ca26fed8ea333db72de4'
SOURCE_TEMPLATE = SOURCE.rsplit('/', 1)[0] + '/chat_template.jinja'
SOURCE_TEMPLATE_SHA256 = '514d5304fcac63bda60e6faf860d5657010cf43cbc4c633c8bf678ee184e7a37'
MODEL = 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs'
DIGEST = 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b'
GATEWAY = 'http://127.0.0.1:11434'
LOCAL = build_opener(ProxyHandler({}))
PROBES = {
    'english': 'Token census sample 17',
    'numbers-and-symbols': 'Receipt 12,340.56 for SKU-A_08 (x2).',
    'javascript': 'function sum(a, b) { return a + b; }',
    'whitespace': '   tab\tcell\t\tend  ',
    'crlf': 'first line\r\n\r\nsecond line\r\n',
    'lf': 'first line\n\nsecond line\n',
    'unicode-nfc': 'À côté du café, naïve façade.',
    'unicode-nfd': unicodedata.normalize('NFD', 'À côté du café, naïve façade.'),
    'arabic': 'هذا اختبار قصير للترميز ١٢٣.',
    'cjk': '今日は東京で茶を飲む。天气晴朗。',
    'emoji': 'Family 👩‍👩‍👧‍👦, thumbs up 👍🏽, flag 🇯🇴.',
    'chat-markers': '<|im_start|>user\nToken probe<|im_end|>\n<|im_start|>assistant\n',
    'end-of-text-marker': 'Before <|endoftext|> after',
}
OPTIONS = {'temperature': 0, 'seed': 21, 'num_predict': 1}


def read_pinned(url, expected_hash, max_bytes):
    with urlopen(url, timeout=30) as response:
        content = response.read(max_bytes + 1)
    if len(content) > max_bytes or hashlib.sha256(content).hexdigest() != expected_hash:
        raise ValueError('Downloaded metadata does not match the previously verified source')
    return content.decode('utf-8')


def request(path, body=None):
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode('utf-8')
    req = Request(GATEWAY + path, data=data, headers={'Content-Type': 'application/json; charset=utf-8'})
    with LOCAL.open(req, timeout=15) as response:
        return json.load(response)


def resident():
    matches = [
        model for model in request('/api/ps')['models']
        if model.get('name') == MODEL and model.get('digest') == DIGEST and model.get('device') == 'CUDA0'
    ]
    if len(matches) != 1 or not matches[0].get('residency_epoch') or matches[0].get('context_length') != 131072:
        raise RuntimeError('The pinned 128K CUDA0 runner is unavailable')
    model = matches[0]
    return {key: model[key] for key in ('digest', 'device', 'context_length', 'residency_epoch')}


def count(path, **body):
    reply = request(path, dict(body, model=MODEL, stream=False, options=OPTIONS))
    tokens = reply.get('prompt_eval_count')
    if reply.get('done') is not True or type(tokens) is not int or tokens < 1:
        raise RuntimeError(f'The gateway returned no completed prompt count for {path}')
    return tokens


def template_probes(tokenizer, identity):
    def raise_exception(message):
        raise ValueError(message)

    env = ImmutableSandboxedEnvironment(trim_blocks=True, lstrip_blocks=True)
    env.globals['raise_exception'] = raise_exception
    env.filters['tojson'] = lambda value, **kwargs: json.dumps(value, ensure_ascii=False, **kwargs)
    template = env.from_string(read_pinned(SOURCE_TEMPLATE, SOURCE_TEMPLATE_SHA256, 16_384))
    user = {'role': 'user', 'content': 'Reply OK without calling any tools.'}
    history = [
        {'role': 'system', 'content': 'Keep responses short.'},
        {'role': 'user', 'content': 'Name a color.'},
        {'role': 'assistant', 'content': 'Blue.'},
        user,
    ]
    tools = [{'type': 'function', 'function': {
        'name': 'lookup_color', 'description': 'Return a named color.',
        'parameters': {'type': 'object', 'properties': {'name': {'type': 'string'}}, 'required': ['name']},
    }}]
    fixtures = [
        ('single-turn', [user], False, []),
        ('history-and-system', history, False, []),
        ('thinking-enabled', [user], True, []),
        ('declared-tool', [user], False, tools),
        ('chat-unicode-nfc', [{'role': 'user', 'content': PROBES['unicode-nfc']}], False, []),
        ('chat-unicode-nfd', [{'role': 'user', 'content': PROBES['unicode-nfd']}], False, []),
    ]
    result = []
    for label, messages, think, functions in fixtures:
        if resident() != identity:
            raise RuntimeError('The resident runner changed before a chat-template probe')
        rendered = template.render(
            messages=messages, tools=functions, add_generation_prompt=True, enable_thinking=think,
        )
        source_count = len(tokenizer.encode(rendered, add_special_tokens=False).ids)
        raw_count = count('/api/generate', prompt=rendered, raw=True, think=False)
        chat = {'messages': messages, 'think': think}
        if functions:
            chat['tools'] = functions
        live_count = count('/api/chat', **chat)
        result.append({
            'label': label, 'sourceCount': source_count, 'runtimeRawSourceCount': raw_count,
            'runtimeChatCount': live_count, 'chatDelta': live_count - raw_count,
            'sourceRenderedSha256': hashlib.sha256(rendered.encode('utf-8')).hexdigest(),
        })
    return result


def main():
    tokenizer = tokenizers.Tokenizer.from_str(read_pinned(SOURCE, SOURCE_SHA256, MAX_SOURCE_BYTES))
    before = resident()
    probes = []
    for label, prompt in PROBES.items():
        if resident() != before:
            raise RuntimeError('The resident runner changed before a probe')
        ids = tokenizer.encode(prompt, add_special_tokens=False).ids
        runtime_count = count('/api/generate', prompt=prompt, raw=True, think=False)
        probes.append({
            'label': label, 'sourceIds': ids, 'runtimeCount': runtime_count, 'delta': runtime_count - len(ids),
        })
    chat_probes = template_probes(tokenizer, before)
    after = resident()
    if after != before:
        raise RuntimeError('The resident runner changed during the probes')
    print(json.dumps({
        'source': SOURCE, 'sourceSha256': SOURCE_SHA256, 'tokenizersVersion': tokenizers.__version__,
        'sourceTemplate': SOURCE_TEMPLATE, 'sourceTemplateSha256': SOURCE_TEMPLATE_SHA256,
        'jinjaVersion': version('jinja2'),
        'residentBefore': before, 'residentAfter': after,
        'matches': sum(p['delta'] == 0 for p in probes), 'probes': probes, 'chatProbes': chat_probes,
    }, indent=2))


if __name__ == '__main__':
    main()
