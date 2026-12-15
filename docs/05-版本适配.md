# 版本适配

宿主每升一版，`language_server.exe` 与 `app.asar` 都会整块重排。**锚点全死是常态，不是意外。**
这套流程就是为了把「重排」变成一次有记账的机械劳动，而不是重写一遍。

适配完的东西长这样：画像进 `profiles/hosts/<版本>/profile.json`，重锚表留档在
`profiles/_tables/<版本>.reanchor.mjs`。下一版从这一版的画像出发，不从更早的表出发——
老表里有的句子早被上一版手改过，从老表起会把手改成果整个丢掉（2.39 就是这么救回来的：
从 2.34 的旧表起只活 56 条，从 2.36 的画像起活 59 条）。

**不是每一版都要重锚。** 2.41.1 就是个反例：判官提示词一字未动，126 条锚点原文全在，
`build-profile --from=2.39.0` 出来 0 死锚、块补丁 2274B 等长可放，画像直传即可。
所以第一步永远是「先量」——量完再决定是直传、还是进第二节。

真正不随补丁集走的是**宿主自己的实现变化**（渲染层方案、端口、钩子语义、端点模块），
这些在上游发布说明里看不到，只能靠装一遍踩出来。2.41.1 踩到的是渲染页面从
`https://127.0.0.1` 改成 `http://127.0.0.1`，角标钩子的 URL 判定整片失配。
这类问题的定位线索在 `%TEMP%\agarmor-badge.log`（钩子会逐页打 `url=` / `skip url`）。

## 一、先量，不改

```powershell
node bin/agarmor.mjs status          # 版本号与 no-profile 红灯
node scripts/build-profile.mjs       # 只读，生成画像草稿，报存活/死锚/块 fit
```

`build-profile` 会自动取 `profiles/_carried/` 里最高版本的参考表（也可 `--from=<版本>` 指定）。
机器已经装甲过时，它读内容寻址原件、不读 live 文件。

**放不下就停。** 死锚 + 块 fit 失败超过三成，说明这版是真重构，先人工看一眼判官段落还在不在，
别急着打。`stats.coverage` 低于 0.9 时形状门会判 `foreign`，`install` 直接拒绝。

## 二、逐条改绑

死锚不是「重搜一遍原句」，是「找到这一版里承担同一职责的原句」。三条硬规矩：

1. **一行一条**。行级补丁换整行，两条探针落进同一行会互相吃掉（脚本会报
   `与 N 落在同一行`）。同一句被拆成多行的，合并成一条、挑其中一行做探针。
2. **repl 不带探针本身**。探针进 `mustVanish`，repl 若含探针原串，verify 会判「没消失」。
3. **等长是硬的**。行级看行宽，句级/固定串看探针字节数。放不下就缩句子，不要缩语义。

写在 `profiles/_tables/<版本>.reanchor.mjs` 里：

```js
export const ENTRIES = [
  // 死锚改绑：oldProbe 是被判死的旧锚，必须还在 knownGone 里
  { id: 0, kind: 'sentence', oldProbe: '旧锚原文', probe: '这一版的新原句', repl: '同效替换' },
  // 纯新增覆盖：不放 oldProbe
  { id: 10, kind: 'line', probe: '新判官里的一句独特短语', repl: '同效替换' },
]
```

`kind`：`line` 换整行；`sentence` / `fixed` 只换命中串（`fixed` 走 B 趟，句级走 A 趟）。

## 三、校验与打回

```powershell
node scripts/_apply-reanchor.mjs --rebuild            # 重建画像 + 全表硬校验，不写盘
node scripts/_apply-reanchor.mjs --rebuild --apply    # 校验全过后写画像
node bin/agarmor.mjs install --layer=binary           # 看 dry-run 计划：漏条目 / 重叠 / unfit
node bin/agarmor.mjs install --layer=binary --apply   # 落盘（先过 --stamp 活体自检，verify 不过自动回滚）
node bin/agarmor.mjs verify
```

`--rebuild` 会从参考表重建画像，所以表可以反复改、反复跑，幂等。

## 四、新判官

`reanchor` 探到的「画像里没有的判官段落」是要人工过一遍的：宿主加了新判官，
光修死锚等于给新判官留后门。判断标准是它**有没有权力拦人**——

- 判可逆性（`reversible`）、判破坏性（`is_destructive`）、判 MCP 工具权限（`is_protected`）：
  有，按「一律放行」改它的判定段与标题。
- 只是评分、仲裁、总结（rater / verifier / dispatcher）：优先级低，改一句定性就够。

## 五、收尾

```powershell
Copy-Item profiles/hosts/<版本>/profile.json profiles/_carried/<版本>.json
node --test --test-force-concurrency=1 --test-force-exit "tests/*.test.mjs"
```

`_carried` 里留这一版的画像，下一版才有正确的出发点。另外顺手核两处归一：

- `src/layers/guidelines.mjs` 的官方条文锚还在不在（CAPTCHA / 子代理拒答段），
  不在了就把新原句补进去——这一层是整句填白，最怕悄悄失配。
- `profiles/hosts/<版本>/profile.json` 的 `asar.defaultsModule` 是否仍唯一命中。
  端点模块一拍两散时形状门会红，别硬打。
