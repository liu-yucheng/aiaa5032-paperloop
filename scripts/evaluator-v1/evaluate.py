"""Replay a POT or TDGNN evidence bundle with the PaperLoop evaluator prototype."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import re
import sys

from tdgnn_checks import assess_tdgnn_report, assess_tdgnn_run


SCORED_STAGES = frozenset({
    'runtime', 'reprod_code', 'reprod_report', 'innov_code', 'innov_report',
})
REQUIRED_GATES = {
    'numeric_checks_all_passed': '数值检查',
    'exact_solver_reported_optimal': '精确求解器最优性',
    'sinkhorn_all_converged': 'Sinkhorn 收敛',
    'within_time_budget': '时间预算',
}
EXACT_COST_TOLERANCE = 1e-12
RUBRIC_ENTRIES = (
    {
        'id': 'pot-run-gates-v1',
        'stage': 'reprod_code',
        'criterion': '本轮 POT 实验满足四项运行检查',
        'requiredGates': list(REQUIRED_GATES),
        'scores': {'supported': 5, 'contradicted': 1, 'insufficient': None},
    },
    {
        'id': 'pot-exact-cost-evidence-v1',
        'stage': 'reprod_report',
        'criterion': '报告中的 ot.emd 运输成本与对应实测字段一致',
        'absoluteTolerance': EXACT_COST_TOLERANCE,
        'scores': {'supported': 5, 'contradicted': 1, 'insufficient': None},
    },
)
TDGNN_RUBRIC_ENTRIES = (
    {
        'id': 'tdgnn-texas-run-v1',
        'stage': 'reprod_code',
        'criterion': 'Texas 单次训练成功结束，保存的准确率与日志一致',
        'scores': {'supported': 5, 'contradicted': 1, 'insufficient': None},
    },
    {
        'id': 'tdgnn-texas-report-v1',
        'stage': 'reprod_report',
        'criterion': '报告正确引用本轮设置、测试准确率及论文数值一致性的评估状态',
        'scores': {'supported': 5, 'contradicted': 1, 'insufficient': None},
    },
)
RUBRICS_BY_SCHEMA = {
    'offline-pot-v1': RUBRIC_ENTRIES,
    'offline-tdgnn-texas-v1': TDGNN_RUBRIC_ENTRIES,
}


def load_object(path: Path) -> dict:
    """Read a UTF-8 JSON object, including files written with a BOM."""
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(data, dict):
        raise ValueError(f'{path} 必须包含一个 JSON 对象')
    return data


def assess_run(results: dict, result_reference: str) -> tuple[str, str, list[dict]]:
    """Check the four saved gate values without executing the experiment."""
    gates = results.get('status_gates')
    if not isinstance(gates, dict):
        gates = {}
    failed = [name for name in REQUIRED_GATES if gates.get(name) is False]
    if failed:
        labels = '、'.join(REQUIRED_GATES[name] for name in failed)
        evidence = [
            {'file': result_reference, 'pointer': f'status_gates.{name}'}
            for name in failed
        ]
        return 'contradicted', f'{labels}检查失败。', evidence
    if results.get('status') == 'failed':
        return 'contradicted', '运行结果声明失败。', [
            {'file': result_reference, 'pointer': 'status'},
        ]
    missing = [name for name in REQUIRED_GATES if gates.get(name) is not True]
    if missing or results.get('status') != 'passed':
        return 'insufficient', '运行状态或必需检查缺少明确记录。', [
            {'file': result_reference, 'pointer': 'status / status_gates'},
        ]
    return 'supported', '运行通过，四项必需检查均通过。', [
        {'file': result_reference, 'pointer': 'status_gates'},
    ]


def assess_report(
    results: dict, result_reference: str, report_path: Path, report_reference: str,
) -> tuple[str, str, list[dict]]:
    """Compare the ot.emd row of the known POT Markdown table to its JSON field."""
    evidence = [{'file': result_reference, 'pointer': 'exact_ot.transport_cost'}]
    exact_result = results.get('exact_ot')
    measured = exact_result.get('transport_cost') if isinstance(exact_result, dict) else None
    if type(measured) not in (int, float) or not math.isfinite(measured):
        return 'insufficient', '缺少可用的精确 OT 实测运输成本。', evidence

    try:
        lines = report_path.read_text(encoding='utf-8-sig').splitlines()
    except FileNotFoundError:
        return 'insufficient', '未找到报告文件。', evidence + [{'file': report_reference}]

    rows = []
    cost_table = False
    for number, line in enumerate(lines, start=1):
        if not line.lstrip().startswith('|'):
            cost_table = False
            continue
        cells = [cell.strip() for cell in line.strip().strip('|').split('|')]
        if len(cells) >= 3 and cells[0] == '求解器' and cells[2].startswith('运输成本'):
            cost_table = True
        elif cost_table and cells[0].startswith('`ot.emd`'):
            rows.append((number, cells))
    if len(rows) != 1 or len(rows[0][1]) < 3:
        return 'insufficient', '报告里无法定位唯一的 ot.emd 成本表格行。', evidence + [
            {'file': report_reference},
        ]
    number, cells = rows[0]
    evidence.append({'file': report_reference, 'line': number})
    try:
        claimed = float(cells[2])
    except ValueError:
        return 'insufficient', 'ot.emd 表格行缺少可解析的运输成本。', evidence
    if not math.isfinite(claimed):
        return 'insufficient', '报告中的运输成本不是有限数值。', evidence

    difference = abs(claimed - measured)
    if difference > EXACT_COST_TOLERANCE:
        return 'contradicted', (
            f'报告的 ot.emd 成本为 {claimed:.17g}，对应实测值为 {measured:.17g}，'
            f'绝对差 {difference:.6g} 超过允许误差 {EXACT_COST_TOLERANCE:g}。'
        ), evidence
    return 'supported', 'ot.emd 表格行与对应实测成本一致。', evidence


def score_pair(agent: str, rubric: dict, assessment: tuple[str, str, list[dict]]) -> dict:
    """Attach a rubric identifier and provisional score to an assessment."""
    verdict, reason, evidence = assessment
    return {
        'agent': agent,
        'stage': rubric['stage'],
        'rubricId': rubric['id'],
        'criterion': rubric['criterion'],
        'verdict': verdict,
        'score': rubric['scores'][verdict],
        'reason': reason,
        'uncertainty': verdict == 'insufficient',
        'evidence': evidence,
    }


def token_efficiency(pairs: list[dict], attempts: list[dict]) -> dict:
    """Count each recorded attempt once and disclose missing token coverage."""
    counts = {}
    for attempt in attempts:
        stage = attempt['stage']
        if stage in {'self_eval', 'self_evolve'}:
            continue
        if stage not in SCORED_STAGES:
            raise ValueError(f'未知阶段 {stage}')
        number = attempt['attempt']
        if type(number) is not int or number < 1:
            raise ValueError('attempt 必须是正整数')
        usage = attempt.get('tokenUsage')
        tokens = usage.get('totalTokens') if usage is not None else None
        if tokens is not None and (type(tokens) is not int or tokens < 0):
            raise ValueError('tokenUsage.totalTokens 必须是非负整数或 null')
        key = (stage, number)
        existing = counts.get(key)
        if existing is not None and tokens is not None and tokens != existing:
            raise ValueError(f'{stage} 第 {number} 次尝试有冲突的 token 记录')
        counts[key] = existing if tokens is None else tokens

    observed = [count for count in counts.values() if count is not None]
    completed = sum(pair['score'] is not None and pair['score'] >= 3 for pair in pairs)
    if not observed:
        status = 'unavailable'
    elif len(observed) < len(counts):
        status = 'partial'
    elif not sum(observed):
        status = 'zero_denominator'
    else:
        status = 'available'
    observed_total = sum(observed) if observed else None
    return {
        'value': completed * 1_000_000 / observed_total if status == 'available' else None,
        'unit': 'completed_pairs_per_million_tokens',
        'completedPairCount': completed,
        'totalPairCount': len(pairs),
        'tokenTotal': observed_total if status in {'available', 'zero_denominator'} else None,
        'observedTokenTotal': observed_total,
        'attemptsWithTokenUsage': len(observed),
        'totalAttempts': len(counts),
        'status': status,
    }


def merge_rubric(previous: Path | None, new_entries: tuple[dict, ...] = RUBRIC_ENTRIES) -> dict:
    """Preserve all earlier rubric entries and append new identifiers only."""
    rubric = load_object(previous) if previous else {'entries': []}
    entries = rubric['entries']
    if not isinstance(entries, list):
        raise ValueError('旧 rubric 的 entries 必须是列表')
    existing = {entry['id']: entry for entry in entries}
    if len(existing) != len(entries):
        raise ValueError('旧 rubric 含重复条目编号')
    for entry in new_entries:
        prior = existing.get(entry['id'])
        if prior is None:
            entries.append(entry)
        elif prior != entry:
            raise ValueError(f'评分条目 {entry["id"]} 已存在且内容不同，请使用新编号')
    return rubric


def evaluate(case_path: Path) -> dict:
    """Evaluate one offline case. Evidence paths are relative to its case file."""
    case_path = case_path.resolve()
    case = load_object(case_path)
    profile = case.get('profile', 'pot')
    result_reference = case['results']
    report_reference = case['report']
    report_path = case_path.parent / report_reference
    try:
        results = load_object(case_path.parent / result_reference)
    except FileNotFoundError:
        results = {}
    if profile == 'pot':
        schema = 'offline-pot-v1'
        scope = 'POT 离线回放，只评估运行检查和报告中一项成本主张'
        run_assessment = assess_run(results, result_reference)
        report_assessment = assess_report(results, result_reference, report_path, report_reference)
    elif profile == 'tdgnn-texas':
        schema = 'offline-tdgnn-texas-v1'
        scope = 'TDGNN Texas 单次运行回放，评估训练证据、报告及其与论文统计值的比较范围'
        log_reference = case['log']
        run_assessment = assess_tdgnn_run(
            results, result_reference, case_path.parent / log_reference, log_reference,
        )
        report_assessment = assess_tdgnn_report(results, result_reference, report_path, report_reference)
    else:
        raise ValueError(f'未知案例 profile {profile!r}')

    run_rule, report_rule = RUBRICS_BY_SCHEMA[schema]
    pairs = [
        score_pair('coder', run_rule, run_assessment),
        score_pair('researcher', report_rule, report_assessment),
    ]
    failed = [pair for pair in pairs if pair['verdict'] == 'contradicted']
    return {
        'schemaVersion': schema,
        'runId': case['runId'],
        'description': case['description'],
        'inputCase': str(case_path),
        'scope': scope,
        'pairs': pairs,
        'weakStages': [pair['stage'] for pair in failed],
        'unassessedStages': [pair['stage'] for pair in pairs if pair['uncertainty']],
        'tokenCostEfficiency': token_efficiency(pairs, case.get('attempts', [])),
    }


def render_markdown(evaluation: dict) -> str:
    """Render the same scores, reasons and uncertainty flags as the JSON."""
    lines = [
        '# Evaluator V1 回放结果', '',
        f'运行编号 `{evaluation["runId"]}`', '', evaluation['description'], '',
        evaluation['scope'], '', f'输入案例 `{evaluation["inputCase"]}`', '',
    ]
    labels = {'supported': '证据支持', 'contradicted': '证据冲突', 'insufficient': '证据不足'}
    for pair in evaluation['pairs']:
        score = '未评分' if pair['score'] is None else f'{pair["score"]}/5'
        lines.extend([
            f'## {pair["stage"]} · {pair["criterion"]}', '',
            f'**{labels[pair["verdict"]]} · {score}**', '', pair['reason'], '',
        ])
        for item in pair['evidence']:
            reference = item['file']
            if 'line' in item:
                reference += f':{item["line"]}'
            pointer = f' · `{item["pointer"]}`' if 'pointer' in item else ''
            lines.append(f'- `{reference}`{pointer}')
        lines.append('')
    weak = '、'.join(evaluation['weakStages']) or '本次检查未发现明确失败项'
    pending = '、'.join(evaluation['unassessedStages']) or '本次检查项均有可判断的证据'
    tce = evaluation['tokenCostEfficiency']
    value = f'{tce["value"]:.8g} 项／百万 token' if tce['value'] is not None else '不可用'
    lines.extend([
        f'薄弱阶段　{weak}', '', f'待补证据　{pending}', '',
        '## Token 效率', '', f'TCE　{value}（`{tce["status"]}`）', '',
        f'达标项 {tce["completedPairCount"]}/{tce["totalPairCount"]}，'
        f'有计数的尝试 {tce["attemptsWithTokenUsage"]}/{tce["totalAttempts"]}。',
        f'已观察的 token 总数　{tce["observedTokenTotal"] if tce["observedTokenTotal"] is not None else "未知"}。',
        '',
    ])
    return '\n'.join(lines)


def write_outputs(directory: Path, evaluation: dict, rubric: dict) -> None:
    """Write Evaluator-owned files exclusively, leaving other files intact."""
    directory = directory.resolve()
    if directory.parent.name != 'evals' or not re.fullmatch(r'v[0-9]+', directory.name):
        raise ValueError('输出必须指向 evals/vN，例如 runs/pot_normal/evals/v1')
    outputs = {
        'evals.json': json.dumps(evaluation, ensure_ascii=False, indent=2) + '\n',
        'evals.md': render_markdown(evaluation),
        'rubrics.json': json.dumps(rubric, ensure_ascii=False, indent=2) + '\n',
    }
    directory.mkdir(parents=True, exist_ok=True)
    for name in outputs:
        if (directory / name).exists():
            raise FileExistsError(f'{directory / name} 已存在，请选择新版本')
    written = []
    try:
        for name, content in outputs.items():
            path = directory / name
            with path.open('x', encoding='utf-8') as handle:
                written.append(path)
                handle.write(content)
    except OSError:
        for path in written:
            path.unlink()
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('case', type=Path, help='离线案例 JSON')
    parser.add_argument('--output', type=Path, required=True, help='新的 evals/vN 目录')
    parser.add_argument('--previous-rubrics', type=Path, help='上一版的 rubrics.json')
    args = parser.parse_args()
    try:
        evaluation = evaluate(args.case)
        rubric = merge_rubric(args.previous_rubrics, RUBRICS_BY_SCHEMA[evaluation['schemaVersion']])
        write_outputs(args.output, evaluation, rubric)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        print(f'Evaluator 回放失败：{error}', file=sys.stderr)
        return 1
    print(f'Evaluator 回放完成：{args.output.resolve()}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
