"""Compare sampled IQ4_XS feed-forward rows with the pinned BF16 source."""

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


def compare_matrix(gguf, layer, file, total, header, target, source):
    name = f'blk.{layer}.{target}.weight'
    source_name = f'model.language_model.layers.{layer}.mlp.{source}.weight'
    (columns, rows), kind, offset = gguf[name]
    if kind != 23 or (columns, rows) not in ((5120, 17408), (17408, 5120)):
        raise ValueError(f'Unexpected GGUF IQ4_XS matrix shape for {name}')
    row_bytes = columns // 256 * IQ4_BLOCK.size
    samples = []
    for row in (0, rows // 2):
        offset_in_file = WEIGHTS_START + offset + row * row_bytes
        target_row = list(dequantize(fetch_range(ARCHIVE, offset_in_file, row_bytes, ARCHIVE_BYTES)))
        source_rows = source_bf16(file, total, header, source_name, (rows, columns), row * columns, 2 * columns)
        samples.append({
            'row': row,
            'cosine': cosine(target_row, source_rows[:columns]),
            'neighborCosine': cosine(target_row, source_rows[columns:]),
        })
    return {'gguf': name, 'source': source_name, 'sourceShard': file, 'columns': columns, 'samples': samples}


if __name__ == '__main__':
    tensors = read_gguf_header(fetch_range(ARCHIVE, 0, WEIGHTS_START, ARCHIVE_BYTES), read_tensors=True)
    results = []
    for layer, (shard, size) in SHARDS.items():
        filename = f'model-{shard:05d}-of-00012.safetensors'
        metadata = safetensors_header(filename, size)
        results.extend(compare_matrix(tensors, layer, filename, size, metadata, target, source)
                       for target, source in PROJECTIONS.items())
    print(json.dumps({'source': SOURCE, 'archive': ARCHIVE, 'matrices': results}, indent=2))
