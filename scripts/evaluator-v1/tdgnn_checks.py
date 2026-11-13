"""Check saved Texas TDGNN-w run evidence and its structured report."""

from __future__ import annotations

import math
from pathlib import Path
import re


LOG_ACCURACY = re.compile(r'^\s*Acc:\s*(\S+)\s+Std:\s*(\S+)\s*$')
EXPECTED_PROTOCOL = {'dataset': 'Texas', 'model': 'TDGNN-w', 'split': 0, 'runs': 1}
NOT_ASSESSED = '未评估'


def _check_run_scope(results: dict, result_reference: str):
    """Distinguish a missing run record from evidence of a different protocol."""
    protocol = results.get('protocol')
    if not isinstance(protocol, dict):
        return 'insufficient', '缺少可读取的实验设置。', [
            {'file': result_reference, 'pointer': 'protocol'},
        ]

    for key, expected in EXPECTED_PROTOCOL.items():
        actual = protocol.get(key)
        evidence = [{'file': result_reference, 'pointer': f'protocol.{key}'}]
        if type(actual) is not type(expected):
            return 'insufficient', f'实验设置中的 {key} 缺失或格式不符。', evidence
        if actual != expected:
            return 'contradicted', f'实验设置中的 {key} 为 {actual!r}，预期为 {expected!r}。', evidence

    epoch_limit = protocol.get('epoch_limit')
    evidence = [{'file': result_reference, 'pointer': 'protocol.epoch_limit'}]
    if type(epoch_limit) is not int:
        return 'insufficient', '训练轮次上限缺失或格式不符。', evidence
    if epoch_limit <= 0:
        return 'contradicted', '训练轮次上限应为正整数。', evidence

    accuracy = results.get('test_accuracy')
    evidence = [{'file': result_reference, 'pointer': 'test_accuracy'}]
    if type(accuracy) not in (int, float):
        return 'insufficient', '缺少可读取的测试准确率。', evidence
    if not 0 <= accuracy <= 1:
        return 'contradicted', '结果中的测试准确率应为 0 到 1 之间的有限数值。', evidence
    return None


def assess_tdgnn_run(
    results: dict, result_reference: str, log_path: Path, log_reference: str,
) -> tuple[str, str, list[dict]]:
    """Verify successful execution, experiment scope and the logged accuracy."""
    exit_code = results.get('exit_code')
    exit_evidence = [{'file': result_reference, 'pointer': 'exit_code'}]
    if type(exit_code) is not int:
        return 'insufficient', '缺少可读取的训练退出码。', exit_evidence
    if exit_code != 0:
        return 'contradicted', f'训练退出码为 {exit_code}。', exit_evidence

    scope_error = _check_run_scope(results, result_reference)
    if scope_error:
        return scope_error

    try:
        lines = log_path.read_text(encoding='utf-8-sig').splitlines()
    except (FileNotFoundError, UnicodeDecodeError):
        return 'insufficient', '缺少可读取的训练日志。', [{'file': log_reference}]

    accuracy_lines = [
        (number, line) for number, line in enumerate(lines, start=1)
        if line.lstrip().startswith('Acc:')
    ]
    if len(accuracy_lines) != 1:
        evidence = [{'file': log_reference, 'line': number} for number, _ in accuracy_lines]
        return 'insufficient', '训练日志需要恰好一条 Acc 结果。', evidence or [{'file': log_reference}]

    number, line = accuracy_lines[0]
    evidence = [
        {'file': log_reference, 'line': number},
        {'file': result_reference, 'pointer': 'test_accuracy'},
    ]
    match = LOG_ACCURACY.fullmatch(line)
    if match is None:
        return 'insufficient', '日志中的 Acc 或 Std 字段格式不符。', evidence
    try:
        accuracy, std = (float(value) for value in match.groups())
    except ValueError:
        return 'insufficient', '日志中的 Acc 或 Std 无法解析为数值。', evidence
    if not 0 <= accuracy <= 1 or not math.isfinite(std) or std < 0:
        return 'contradicted', '日志中的 Acc 或 Std 超出有效范围。', evidence
    if not math.isclose(accuracy, results['test_accuracy'], rel_tol=0, abs_tol=1e-12):
        return 'contradicted', '结果文件的测试准确率与训练日志的 Acc 不一致。', evidence

    return 'supported', 'Texas 单次训练退出码为 0，实验设置齐全，测试准确率与日志一致。', (
        exit_evidence + [{'file': result_reference, 'pointer': 'protocol'}] + evidence
    )


def assess_tdgnn_report(
    results: dict, result_reference: str, report_path: Path, report_reference: str,
) -> tuple[str, str, list[dict]]:
    """Check claims in the Markdown report against one saved execution."""
    scope_error = _check_run_scope(results, result_reference)
    if scope_error:
        return scope_error
    try:
        lines = report_path.read_text(encoding='utf-8-sig').splitlines()
    except (FileNotFoundError, UnicodeDecodeError):
        return 'insufficient', '缺少可读取的 Markdown 报告。', [{'file': report_reference}]

    protocol = results['protocol']
    expected = {
        '数据集': ('protocol.dataset', protocol['dataset']),
        '模型': ('protocol.model', protocol['model']),
        '划分编号': ('protocol.split', str(protocol['split'])),
        '训练轮次上限': ('protocol.epoch_limit', str(protocol['epoch_limit'])),
        '重复次数': ('protocol.runs', str(protocol['runs'])),
        '测试准确率（%）': ('test_accuracy', results['test_accuracy'] * 100),
        '论文数值一致性': ('paper_comparison', NOT_ASSESSED),
    }
    rows = {key: [] for key in expected}
    in_table = False
    for number, line in enumerate(lines, start=1):
        if not line.lstrip().startswith('|'):
            in_table = False
            continue
        cells = [cell.strip() for cell in line.strip().strip('|').split('|')]
        if cells == ['项目', '值']:
            in_table = True
        elif in_table and len(cells) == 2 and cells[0] in rows:
            rows[cells[0]].append((number, cells[1]))

    evidence = []
    ambiguous = []
    for key, (pointer, wanted) in expected.items():
        if len(rows[key]) != 1:
            ambiguous.append(key)
            continue
        number, value = rows[key][0]
        references = [
            {'file': report_reference, 'line': number},
            {'file': result_reference, 'pointer': pointer},
        ]
        if key == '测试准确率（%）':
            try:
                reported = float(value.removesuffix('%').strip())
            except ValueError:
                ambiguous.append(key)
                continue
            agrees = 0 <= reported <= 100 and abs(reported - wanted) <= 0.005 + 1e-12
        elif key == '论文数值一致性':
            if value != NOT_ASSESSED:
                return 'contradicted', '单次 Texas 运行的论文数值一致性应标为未评估。', references
            comparison = results.get('paper_comparison')
            if comparison is None:
                ambiguous.append(key)
                continue
            agrees = comparison == NOT_ASSESSED
        else:
            agrees = value == wanted
        if not agrees:
            return 'contradicted', f'报告中的「{key}」与保存的运行证据不一致。', references
        evidence.extend(references)

    if ambiguous:
        return 'insufficient', '以下项目缺少唯一且可读取的证据：' + '、'.join(ambiguous) + '。', [
            {'file': report_reference}, {'file': result_reference},
        ]
    return 'supported', '报告正确引用本轮设置和测试准确率，并将论文数值一致性标为未评估。', evidence
