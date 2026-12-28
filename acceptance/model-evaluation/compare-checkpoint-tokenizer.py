"""Compare pinned tokenizer metadata without loading model tensors.

Name: compare-checkpoint-tokenizer.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: checkpoint tokenizer inputs and pinned reference data
Outputs: compare checkpoint tokenizer results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Reads model artifacts and reports comparison results.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import argparse
import hashlib
import io
import json
from pathlib import Path
import struct
from urllib.request import Request, urlopen


SOURCE = (
    'https://huggingface.co/DavidAU/'
    'Qwen3.8-27B-TURBO-Fable-Cold-Fusion-735-882-Heretic-Uncensored-NM-DAU/'
    'resolve/079b2b268c637b77f2fb4ab6a5ca1edc47d462a5/tokenizer.json'
)
ARCHIVE = (
    'https://huggingface.co/DavidAU/'
    'Qwen3.8-27B-TURBO-Fable-Cold-Fusion-735-882-Heretic-Uncensored-NEO-CODER-MAX-MTP-GGUF/'
    'resolve/c5d70cf08a2b0e4671e17cf2cc0ce3d822eae83a/'
    'Qwen3.8-27B-TBrill-TurboFCFusion-735-882-Here-Uncen-NEO-CODER-MAX-MTP-IQ4_XS.gguf'
)
ARCHIVE_BYTES = 15_534_067_200
HEADER_BYTES = 11_234_816
MAX_SOURCE_BYTES = 24_000_000
SCALAR = {0: 'B', 1: 'b', 2: 'H', 3: 'h', 4: 'I', 5: 'i', 6: 'f', 7: '?', 10: 'Q', 11: 'q', 12: 'd'}


def fetch_metadata():
    header = fetch_range(ARCHIVE, 0, HEADER_BYTES, ARCHIVE_BYTES)
    with urlopen(SOURCE, timeout=30) as response:
        raw_source = response.read(MAX_SOURCE_BYTES + 1)
    if len(raw_source) > MAX_SOURCE_BYTES:
        raise ValueError('The tokenizer file exceeds the download limit')
    return header, raw_source


def fetch_range(url, start, size, total):
    end = start + size - 1
    request = Request(url, headers={'Range': f'bytes={start}-{end}', 'Accept-Encoding': 'identity'})
    with urlopen(request, timeout=30) as response:
        expected = f'bytes {start}-{end}/{total}'
        if response.status != 206 or response.headers.get('Content-Range') != expected:
            raise ValueError('The server did not honor the pinned byte range')
        data = response.read(size + 1)
    if len(data) != size:
        raise ValueError('The pinned byte range is incomplete')
    return data


def read_gguf_header(header, *, read_tensors=False):
    stream = io.BytesIO(header)

    def unpack(code):
        fmt = '<' + code
        return struct.unpack(fmt, stream.read(struct.calcsize(fmt)))[0]

    def string():
        size = unpack('Q')
        if size > HEADER_BYTES - stream.tell():
            raise ValueError('GGUF string extends outside the metadata range')
        return stream.read(size).decode('utf-8')

    def value(kind, keep):
        if kind in SCALAR:
            return unpack(SCALAR[kind])
        if kind == 8:
            return string()
        if kind == 9:
            item_kind, count = unpack('I'), unpack('Q')
            if count > HEADER_BYTES - stream.tell() or item_kind == 9:
                raise ValueError('Invalid GGUF metadata array')
            if keep:
                return [value(item_kind, True) for _ in range(count)]
            for _ in range(count):
                value(item_kind, False)
            return None
        raise ValueError(f'Unknown GGUF metadata type: {kind}')

    if stream.read(4) != b'GGUF' or unpack('I') != 3:
        raise ValueError('Expected a GGUF v3 archive')
    tensors, fields = unpack('Q'), unpack('Q')
    if tensors != 866 or fields != 49:
        raise ValueError('The published GGUF metadata does not match the verified artifact')
    metadata = {}
    for _ in range(fields):
        key = string()
        keep = not read_tensors and key.startswith('tokenizer.ggml.')
        kind = unpack('I')
        field_value = value(kind, keep)
        if keep:
            metadata[key.removeprefix('tokenizer.ggml.')] = field_value
    if read_tensors:
        for _ in range(tensors):
            name = string()
            dimensions = unpack('I')
            if not 1 <= dimensions <= 4:
                raise ValueError(f'Unexpected dimensions for {name}')
            shape = tuple(unpack('Q') for _ in range(dimensions))
            metadata[name] = (shape, unpack('I'), unpack('Q'))
    return metadata


def compare(metadata, source):
    vocab = {token_id: token for token, token_id in source['model']['vocab'].items()}
    for token in source['added_tokens']:
        token_id = token['id']
        if token_id in vocab and vocab[token_id] != token['content']:
            raise ValueError(f'Conflicting source token at ID {token_id}')
        vocab[token_id] = token['content']

    tokens = metadata['tokens']
    shared = [token_id for token_id in vocab if 0 <= token_id < len(tokens)]
    differences = [token_id for token_id in shared if vocab[token_id] != tokens[token_id]]
    merges = [' '.join(item) if isinstance(item, list) else item for item in source['model']['merges']]
    return {
        'sourceTokenIds': len(vocab),
        'ggufTokenIds': len(tokens),
        'sharedIds': len(shared),
        'matchedSharedIds': len(shared) - len(differences),
        'sourceOnlyIds': len(vocab) - len(shared),
        'ggufOnlyIds': len(tokens) - len(shared),
        'firstMismatchedIds': sorted(differences)[:20],
        'sourceMerges': len(merges),
        'ggufMerges': len(metadata['merges']),
        'mergeOrderMatches': merges == metadata['merges'],
        'sourceModel': source['model']['type'],
        'sourcePreTokenizer': source['pre_tokenizer']['type'],
        'ggufModel': metadata['model'],
        'ggufPreTokenizer': metadata['pre'],
        'eosTokenMatchesAtGgufId': vocab.get(metadata['eos_token_id']) == tokens[metadata['eos_token_id']],
        'padTokenMatchesAtGgufId': vocab.get(metadata['padding_token_id']) == tokens[metadata['padding_token_id']],
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--local-gguf', type=Path)
    parser.add_argument('--local-tokenizer', type=Path)
    args = parser.parse_args()
    if bool(args.local_gguf) != bool(args.local_tokenizer):
        parser.error('--local-gguf and --local-tokenizer must be used together')
    if args.local_gguf:
        if args.local_gguf.stat().st_size != ARCHIVE_BYTES:
            parser.error('the local GGUF size does not match the pinned artifact')
        with args.local_gguf.open('rb') as stream:
            gguf_header = stream.read(HEADER_BYTES)
        with args.local_tokenizer.open('rb') as stream:
            source_bytes = stream.read(MAX_SOURCE_BYTES + 1)
        if len(gguf_header) != HEADER_BYTES or len(source_bytes) > MAX_SOURCE_BYTES:
            parser.error('the local metadata files do not match the expected size bounds')
    else:
        gguf_header, source_bytes = fetch_metadata()
    report = compare(read_gguf_header(gguf_header), json.loads(source_bytes))
    report.update({
        'source': str(args.local_tokenizer) if args.local_tokenizer else SOURCE,
        'archive': str(args.local_gguf) if args.local_gguf else ARCHIVE,
        'sourceBytes': len(source_bytes),
        'archiveBytesRead': len(gguf_header),
        'sourceSha256': hashlib.sha256(source_bytes).hexdigest(),
        'archiveRangeSha256': hashlib.sha256(gguf_header).hexdigest(),
    })
    print(json.dumps(report, indent=2))
