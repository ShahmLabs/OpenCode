"""Sample the pinned source checkpoint against the published GGUF with bounded reads.

Name: compare-checkpoint-mtp.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: checkpoint mtp inputs and pinned reference data
Outputs: compare checkpoint mtp results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Reads model artifacts and reports comparison results.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import json
import math
from pathlib import Path
from runpy import run_path
import struct


CHECKPOINT = run_path(str(Path(__file__).with_name('compare-checkpoint-tokenizer.py')))
SOURCE = CHECKPOINT['SOURCE'].rsplit('/', 1)[0]
ARCHIVE = CHECKPOINT['ARCHIVE']
ARCHIVE_BYTES = CHECKPOINT['ARCHIVE_BYTES']
WEIGHTS_START = CHECKPOINT['HEADER_BYTES']
fetch_range = CHECKPOINT['fetch_range']
read_gguf_header = CHECKPOINT['read_gguf_header']


def safetensors_header(file, total):
    url = f'{SOURCE}/{file}'
    size, = struct.unpack('<Q', fetch_range(url, 0, 8, total))
    if not 0 < size <= 512_000:
        raise ValueError(f'Unexpected Safetensors header length for {file}: {size}')
    return 8 + size, json.loads(fetch_range(url, 8, size, total))


def source_bf16(file, total, header, name, shape, start, count):
    data_start, tensors = header
    tensor = tensors[name]
    first, end = tensor['data_offsets']
    if (tensor['dtype'] != 'BF16' or tensor['shape'] != list(shape)
            or end - first != 2 * math.prod(shape) or 2 * (start + count) > end - first):
        raise ValueError(f'Unexpected dtype, shape, or offset for {name}')
    raw = fetch_range(f'{SOURCE}/{file}', data_start + first + 2 * start, 2 * count, total)
    return [struct.unpack('<f', b'\0\0' + word)[0] for word, in struct.iter_unpack('2s', raw)]


def compare_norms(gguf):
    file, size = 'model-00012-of-00012.safetensors', 3_587_132_840
    header = safetensors_header(file, size)
    pairs = {
        'attn_norm': 'layers.0.input_layernorm',
        'post_attention_norm': 'layers.0.post_attention_layernorm',
        'attn_k_norm': 'layers.0.self_attn.k_norm',
        'attn_q_norm': 'layers.0.self_attn.q_norm',
        'nextn.enorm': 'pre_fc_norm_embedding',
        'nextn.hnorm': 'pre_fc_norm_hidden',
        'nextn.shared_head_norm': 'norm',
    }
    results = []
    for target, source in pairs.items():
        target, source = f'blk.64.{target}.weight', f'mtp.{source}.weight'
        shape, kind, offset = gguf[target]
        if kind != 0 or shape not in ((256,), (5120,)):
            raise ValueError(f'Expected a known MTP FP32 normalization shape for {target}')
        count, = shape
        stored = fetch_range(ARCHIVE, WEIGHTS_START + offset, 4 * count, ARCHIVE_BYTES)
        expected = source_bf16(file, size, header, source, shape, 0, count)
        results.append({
            'source': source,
            'gguf': target,
            'elements': count,
            'exact': stored == struct.pack(f'<{count}f', *expected),
            'exactAfterPlusOne': stored == struct.pack(f'<{count}f', *(x + 1 for x in expected)),
        })
    return results


def compare_q8_matrix(gguf, name, file, size, header, source):
    shape, kind, offset = gguf[name]
    columns, rows = shape
    if columns % 32 or kind != 8:
        raise ValueError(f'Expected a Q8_0 MTP matrix for {name}')
    row_bytes = columns // 32 * 34
    results = []
    for row in (0, rows // 2, rows - 1):
        raw = fetch_range(ARCHIVE, WEIGHTS_START + offset + row * row_bytes, row_bytes, ARCHIVE_BYTES)
        target = [scale * value for scale, *block in struct.iter_unpack('<e32b', raw) for value in block]
        first = max(0, row - 1)
        source_rows = source_bf16(file, size, header, source, (rows, columns), first * columns, 2 * columns)
        at = (row - first) * columns
        expected = source_rows[at:at + columns]
        neighbor = source_rows[columns:] if at == 0 else source_rows[:columns]
        results.append({
            'row': row,
            'cosine': math.sumprod(target, expected) / (math.hypot(*target) * math.hypot(*expected)),
            'neighborCosine': math.sumprod(target, neighbor) / (math.hypot(*target) * math.hypot(*neighbor)),
            'maxAbsoluteError': max(abs(x - y) for x, y in zip(target, expected, strict=True)),
        })
    return {'source': source, 'gguf': name, 'columns': columns, 'sampledRows': results}


def compare_projection(gguf):
    name = 'blk.64.nextn.eh_proj.weight'
    if gguf[name][0] != (10240, 5120):
        raise ValueError('Expected the reviewed MTP projection shape')
    file, size = 'model-mtp-restored.safetensors', 104_857_696
    header = safetensors_header(file, size)
    return compare_q8_matrix(gguf, name, file, size, header, 'mtp.fc.weight')


def compare_layer_matrices(gguf):
    file, size = 'model-00012-of-00012.safetensors', 3_587_132_840
    header = safetensors_header(file, size)
    pairs = {
        'attn_q': 'self_attn.q_proj', 'attn_k': 'self_attn.k_proj',
        'attn_v': 'self_attn.v_proj', 'attn_output': 'self_attn.o_proj',
        'ffn_gate': 'mlp.gate_proj', 'ffn_up': 'mlp.up_proj', 'ffn_down': 'mlp.down_proj',
    }
    return [
        compare_q8_matrix(gguf, f'blk.64.{target}.weight', file, size, header, f'mtp.layers.0.{source}.weight')
        for target, source in pairs.items()
    ]


if __name__ == '__main__':
    header = fetch_range(ARCHIVE, 0, WEIGHTS_START, ARCHIVE_BYTES)
    tensors = read_gguf_header(header, read_tensors=True)
    print(json.dumps({
        'source': SOURCE,
        'archive': ARCHIVE,
        'normalizations': compare_norms(tensors),
        'projection': compare_projection(tensors),
        'layerMatrices': compare_layer_matrices(tensors),
    }, indent=2))
