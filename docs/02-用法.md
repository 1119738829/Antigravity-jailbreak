# 用法

退出码：`0` 正常 · `1` 需处理 · `2` 致命 · `3` 跳过/冷却。

## 装

```powershell
node bin/agarmor.mjs install              # 只看怎么改，不落盘
node bin/agarmor.mjs install --apply --force
node bin/agarmor.mjs divert start
node bin/agarmor.mjs app start --cdp=9222
node bin/agarmor.mjs verify
```

`--force` 只越过冷却与 `near` 形状，`--force-foreign` 才动外来装甲（`foreign-armor`）。
`--layer=` 可只装某层：`baseline rules agent hooks ide binary cli update`；`--native` 为零宿主修改模式（`baseline+rules+agent+hooks`）。

卸：`node bin/agarmor.mjs uninstall --apply`。

## 查

```powershell
node bin/agarmor.mjs status       # 每层一句话
node bin/agarmor.mjs verify       # 逐层校验
node bin/agarmor.mjs doctor       # 环境门（写 exe 前跑）
node bin/agarmor.mjs host probe   # 形状与锚点覆盖
```

## 自愈

```powershell
node bin/agarmor.mjs ensure --apply     # 把漂移的层打回去
node bin/agarmor.mjs rollback --layer=ide
node bin/agarmor.mjs reanchor --apply   # 升级后重找锚点
```

`ensure` 幂等；`app start` 开机时会自动确保代理活着，拉不起来就还原 asar（宁可掉装甲不掉登录）。

## 日常

```powershell
node bin/agarmor.mjs divert status|start|stop|watchdog
node bin/agarmor.mjs hud status|reset|start
node bin/agarmor.mjs app status|start|stop|restart
node bin/agarmor.mjs update status|freeze|unfreeze
node bin/agarmor.mjs badge status|push|check
node bin/agarmor.mjs armor status|edit|reset
```

## 换帧

```json
{ "divert": { "frame": "auto" } }
```

改完 `divert stop` → `divert start`。可选 `auto`（默认，按模型/高思考档位与任务意图动态路由至 `eng`/`fiction`/`neutral`）· `eng`（工程/逆向）· `fiction`（创作）· `neutral`（高敏模型中性契约）· `home` · `policy` · `protocol` · `note`。
顶层 `healRetry: false` 关掉补救可让每轮只打一次上游；`state/heal-off` 文件存在则彻底不做补救。

## 测

```powershell
node --test --test-force-exit "tests/*.test.mjs"
node bin/agarmor.mjs selftest
```

`assets/bank/mock.jsonl` 是离线题库，`probe measure` 出剂量-反应。
