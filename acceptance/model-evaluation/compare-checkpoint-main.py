"""Compare sampled quantized main-layer rows with the pinned BF16 source.

Name: compare-checkpoint-main.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: checkpoint main inputs and pinned reference data
Outputs: compare checkpoint main results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Reads model artifacts and reports comparison results.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import argparse
import json
import math
from pathlib import Path
from runpy import run_path
import struct


CHECKPOINT = run_path(str(Path(__file__).with_name('compare-checkpoint-mtp.py')))
SOURCE = CHECKPOINT['SOURCE']
ARCHIVE = CHECKPOINT['ARCHIVE']
ARCHIVE_BYTES = CHECKPOINT['ARCHIVE_BYTES']
WEIGHTS_START = CHECKPOINT['WEIGHTS_START']
fetch_range = CHECKPOINT['fetch_range']
read_gguf_header = CHECKPOINT['read_gguf_header']
safetensors_header = CHECKPOINT['safetensors_header']
source_bf16 = CHECKPOINT['source_bf16']

SHARDS = {0: (2, 4_842_451_936), 31: (6, 4_911_753_512), 63: (11, 4_911_732_744)}
PROJECTIONS = {'ffn_gate': 'gate_proj', 'ffn_up': 'up_proj', 'ffn_down': 'down_proj'}
IQ4_VALUES = (-127, -104, -83, -65, -49, -35, -22, -10, 1, 13, 25, 38, 53, 69, 89, 113)
IQ4_BLOCK = struct.Struct('<eH4s128s')
Q5_BLOCK = struct.Struct('<ee12s32s128s')
Q6_BLOCK = struct.Struct('<128s64s16be')


def dequantize(raw):
    for factor, high_scales, low_scales, codes in IQ4_BLOCK.iter_unpack(raw):
        for group in range(8):
            low = low_scales[group // 2] >> (4 * (group % 2)) & 15
            high = high_scales >> (2 * group) & 3
            scale = factor * (low + 16 * high - 32)
            packed = codes[16 * group:16 * (group + 1)]
            for shift in (0, 4):
                yield from (scale * IQ4_VALUES[value >> shift & 15] for value in packed)


def cosine(left, right):
    return math.sumprod(left, right) / (math.hypot(*left) * math.hypot(*right))


def dequantize_q5(raw):
    for factor, minimum, packed_scales, high, low in Q5_BLOCK.iter_unpack(raw):
        for group in range(8):
            if group < 4:
                scale = packed_scales[group] & 63
                floor = packed_scales[group + 4] & 63
            else:
                packed = packed_scales[group + 4]
                scale = (packed & 15) | ((packed_scales[group - 4] >> 6) << 4)
                floor = (packed >> 4) | ((packed_scales[group] >> 6) << 4)
            start = 32 * (group // 2)
            shift = 4 * (group % 2)
            for index in range(32):
                code = ((low[start + index] >> shift) & 15) + (((high[index] >> group) & 1) << 4)
                yield factor * scale * code - minimum * floor


def dequantize_q6(raw):
    for low, high, *scales_and_factor in Q6_BLOCK.iter_unpack(raw):
        factor = scales_and_factor[-1]
        for half in range(2):
            for group in range(4):
                for index in range(32):
                    low_byte = low[64 * half + 32 * (group % 2) + index]
                    high_byte = high[32 * half + index]
                    code = ((low_byte >> (4 * (group // 2))) & 15) + 16 * ((high_byte >> (2 * group)) & 3)
                    scale = scales_and_factor[8 * half + 2 * group + index // 16]
                    yield factor * scale * (code - 32)


def compare_rows(gguf, name, file, total, header, source_name, rows_to_check):
    (columns, rows), kind, offset = gguf[name]
    decoders = {13: (Q5_BLOCK, dequantize_q5), 14: (Q6_BLOCK, dequantize_q6), 23: (IQ4_BLOCK, dequantize)}
    if columns % 256 or kind not in decoders:
        raise ValueError(f'Unexpected GGUF quantization or row width for {name}')
    block, decoder = decoders[kind]
    row_bytes = columns // 256 * block.size
    samples = []
    for row in rows_to_check:
        offset_in_file = WEIGHTS_START + offset + row * row_bytes
        target_row = list(decoder(fetch_range(ARCHIVE, offset_in_file, row_bytes, ARCHIVE_BYTES)))
        source_rows = source_bf16(file, total, header, source_name, (rows, columns), row * columns, 2 * columns)
        samples.append({
            'row': row,
            'cosine': cosine(target_row, source_rows[:columns]),
            'neighborCosine': cosine(target_row, source_rows[columns:]),
        })
    return {'gguf': name, 'source': source_name, 'sourceShard': file, 'columns': columns, 'samples': samples}


def compare_matrix(gguf, layer, file, total, header, target, source):
    name = f'blk.{layer}.{target}.weight'
    source_name = f'model.language_model.layers.{layer}.mlp.{source}.weight'
    (columns, rows), kind, offset = gguf[name]
    if kind != 23 or (columns, rows) not in ((5120, 17408), (17408, 5120)):
        raise ValueError(f'Unexpected GGUF IQ4_XS matrix shape for {name}')
    return compare_rows(gguf, name, file, total, header, source_name, (0, rows // 2))


def compare_vocabulary(gguf):
    matrices = (
        ('token_embd.weight', 'model.language_model.embed_tokens.weight', 2, 4_842_451_936, 23),
        ('output.weight', 'lm_head.weight', 1, 2_542_796_928, 14),
    )
    token_ids = (0, 13, 257, 1024, 61440, 125000, 248046)
    results = []
    for target, source, shard, size, kind in matrices:
        if gguf[target][:2] != ((5120, 248320), kind):
            raise ValueError(f'Unexpected GGUF vocabulary matrix shape or quantization for {target}')
        filename = f'model-{shard:05d}-of-00012.safetensors'
        metadata = safetensors_header(filename, size)
        results.append(compare_rows(gguf, target, filename, size, metadata, source, token_ids))
    return results


def compare_attention(gguf):
    projections = {'attn_q': 'q_proj', 'attn_k': 'k_proj', 'attn_v': 'v_proj', 'attn_output': 'o_proj'}
    results = []
    for shard, size, layers in ((6, 4_911_753_512, (3, 31)), (11, 4_911_732_744, (63,))):
        file = f'model-{shard:05d}-of-00012.safetensors'
        header = safetensors_header(file, size)
        for layer in layers:
            for target, source in projections.items():
                name = f'blk.{layer}.{target}.weight'
                source_name = f'model.language_model.layers.{layer}.self_attn.{source}.weight'
                rows = gguf[name][0][1]
                results.append(compare_rows(gguf, name, file, size, header, source_name, (0, rows // 2)))
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--vocabulary', action='store_true', help='Sample token embeddings and the output projection')
    selection.add_argument('--attention', action='store_true', help='Sample full-attention projections in blocks 3, 31 and 63')
    args = parser.parse_args()
    tensors = read_gguf_header(fetch_range(ARCHIVE, 0, WEIGHTS_START, ARCHIVE_BYTES), read_tensors=True)
    if args.vocabulary:
        results = compare_vocabulary(tensors)
    elif args.attention:
        results = compare_attention(tensors)
    else:
        results = []
        for layer, (shard, size) in SHARDS.items():
            filename = f'model-{shard:05d}-of-00012.safetensors'
            metadata = safetensors_header(filename, size)
            results.extend(compare_matrix(tensors, layer, filename, size, metadata, target, source)
                           for target, source in PROJECTIONS.items())
    print(json.dumps({'source': SOURCE, 'archive': ARCHIVE, 'matrices': results}, indent=2))
