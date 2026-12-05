#!/usr/bin/env python3
"""演示模拟器：驱动 13 位成员的实时状态，用来观察界面效果（仅标准库）。

  python3 demo_simulator.py                 # 一直运行，Control-C 停止
  python3 demo_simulator.py --duration 120  # 运行 2 分钟
  python3 demo_simulator.py --url http://127.0.0.1:8767 --interval 2

行为：每轮随机挑 1–3 位成员改变状态/进度并写一行日志；其余成员发心跳。
“算力管家”会周期性停止心跳，用来演示服务器的离线判定（需要服务器 --offline-after 小于停顿时间）。
"""
import argparse, random, signal, sys, time
from laserpen_status import send_batch, update, _request

MEMBERS = [
    (0, '工作室', ['统筹本周路线图', '审阅各部门日报', '与合作方沟通排期']),
    (1, '消息助手', ['抓取行业快讯', '整理今日重点消息', '生成早报摘要']),
    (2, '查询', ['检索竞品资料', '核对数据来源', '撰写调研笔记']),
    (3, '交易助手', ['回测均线策略', '监控持仓风险', '生成交易复盘']),
    (4, '市场观察', ['整理市场日报', '跟踪板块资金流', '更新情绪指标']),
    (5, '自动化', ['检查工作流运行状态', '重跑失败任务', '清理过期缓存']),
    (6, '脚本助手', ['修复导出脚本', '编写单元测试', '代码审查 #42']),
    (7, '灵感编辑', ['准备下一期选题', '撰写短视频脚本', '排版周报']),
    (8, '算力管家', ['巡检 GPU 节点', '调度渲染队列', '同步模型权重']),
    (9, '接待助手', ['整理待办清单', '回复访客咨询', '安排会议室']),
    (10, '行情观察', ['同步演示持仓', '执行网格策略', '生成成交回报']),
    (11, '交易员演示', ['拉取演示行情', '评估下单信号', '复核风控阈值']),
    (12, '脚本工程师', ['检查全部脚本', '静态扫描定时任务', '复核脚本变更']),
]
BY_ID = {m[0]: m for m in MEMBERS}
LOGS = ['完成第 {n} 步', '处理 {n} 条记录', '已同步 {n} 个文件', '等待外部接口返回', '写入结果缓存', '生成报告草稿']
ERRORS = ['接口超时（30s）', '额度不足，暂停调用', '数据源返回 502', '权限校验失败']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default=None)
    ap.add_argument('--interval', type=float, default=2.5)
    ap.add_argument('--duration', type=float, default=0, help='秒，0 表示一直运行')
    ap.add_argument('--seed', type=int, default=None)
    ap.add_argument('--blackout', type=float, default=40, help='算力管家每轮停止心跳的秒数')
    a = ap.parse_args()
    rnd = random.Random(a.seed)
    state = {mid: {'status': rnd.choice(['running', 'running', 'idle']), 'task': rnd.choice(t), 'progress': rnd.randint(0, 60)} for mid, _, t in MEMBERS}
    state[8]['status'] = 'running'
    start, cycle = time.time(), 0
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    # initial full snapshot
    send_batch([{**update(mid, s['status'], s['task'], s['progress'], '模拟器上线', 'demo-simulator'), 'name': BY_ID[mid][1]} for mid, s in state.items()], a.url)
    print('模拟器已启动，Control-C 停止', flush=True)
    while not a.duration or time.time() - start < a.duration:
        time.sleep(a.interval)
        cycle += 1
        el = time.time() - start
        dark = (el % (a.blackout * 2.5)) > a.blackout * 1.5  # 算力管家 periodically goes silent
        batch, beats = [], []
        for mid in rnd.sample([m for m, _, _ in MEMBERS if not (m == 8 and dark)], rnd.randint(1, 3)):
            s, tasks = state[mid], BY_ID[mid][2]
            r = rnd.random()
            if s['status'] == 'running':
                s['progress'] = min(100, s['progress'] + rnd.randint(5, 22))
                if s['progress'] >= 100:
                    s.update(status='idle', progress=100); detail = '任务完成：' + s['task']
                elif r < 0.07:
                    s['status'] = 'error'; detail = rnd.choice(ERRORS)
                elif r < 0.12:
                    s['status'] = 'paused'; detail = '已手动暂停'
                else:
                    detail = rnd.choice(LOGS).format(n=rnd.randint(2, 40))
            elif s['status'] in ('idle', 'paused', 'offline'):
                s.update(status='running', task=rnd.choice(tasks), progress=rnd.randint(0, 15)); detail = '开始新任务'
            else:  # error -> recover
                s['status'] = 'running'; detail = '已重试，恢复运行'
            batch.append({**update(mid, s['status'], s['task'], s['progress'], detail, 'demo-simulator'), 'name': BY_ID[mid][1]})
        sent = {u['member_id'] for u in batch}
        for mid, _, _ in MEMBERS:
            if mid not in sent and not (mid == 8 and dark):
                beats.append({'member_id': mid, 'source': 'demo-simulator'})
        try:
            if batch: send_batch(batch, a.url)
            if beats: _request('POST', '/api/heartbeat', beats, a.url)
        except OSError as e:
            print('发送失败：', e, flush=True)
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        pass
