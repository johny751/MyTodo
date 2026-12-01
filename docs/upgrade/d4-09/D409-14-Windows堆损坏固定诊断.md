# D4-09-14：Windows 堆损坏固定诊断

更新：2026-12-01，Asia/Shanghai。

## 已保留的云端现象

Candidate `46152102454 / attempt 1` 已完成并失败。D404 原始九套中 `legacy-drag` 以 `0xC0000374` 失败，十项启动隔离守卫全部通过。归档绑定的 D404 EXE SHA-256 为 `c5cd052083bbb14bad130fa3137c2e22ee4a68e86028544cbce6cf97c1c276ac`。五次固定旧拖动有四次完整完成 101 项检查并退出码 0，一次以 `0xC0000005` 退出。

D409 使用的 EXE SHA-256 为 `0a25b7854c6fc40240320ef08ae6c4d3706f83da4b142b1bd0d828f0d390d726`。五次补充拖动有三次完整通过、两次以 `0xC0000005` 退出。两份原始诊断归档分别是 `15265239154-d409-legacy-drag-diagnostics-46152102454-1.zip`（D404）和 `15265174480-d409-legacy-drag-diagnostics-d409-46152102454-1.zip`（D409）。这些独立观测不替代原套件失败，也没有足够现场定位损坏写入。

同一 SHA 的 D409 原生 UI 与计时历史报告均报告通过。复核实际截图和几何后发现 `TH409-06` 未验证历史行完整高度。96 DPI 最小窗口历史列表客户区高为 23 px，只能看到记录首行，第二行摘要被裁切。144 DPI 对应客户区高为 52 px，截图可见第二行文本，但原报告没有项目矩形是否完整落在客户区内的断言。现有 `windows/d408-timer.c` 在窗口高度不足时把列表窗口高度压到 `U(40)`，其中还包含列表边框和水平滚动条。

候选修复已将该最小窗口列表高度下限提高到 `U(60)`。独立 Actions 测试探针会读取 `LB_GETITEMRECT` 与 LISTBOX 客户区，并在 96/144 DPI 下断言至少完整显示 `U(42)` 高的固定行。此修复尚未由新 SHA 云端运行验证。

## 2026-12-01 的 659f107 固定拖动结果

Candidate `46503042624 / attempt 1` 失败。D404 与 D409 原始九套件均为 9/9。独立固定复跑中，D404 第 1/5 次、D409 第 1/5 次在“子项详情替换父项详情并保留返回路径”通过后，以 `0xC0000005` 退出，其余各四次完成 101 项并退出码为 0。两次失败都没有 WER 事件或转储，构建产物也没有匹配 PDB。D404 可执行文件 SHA-256 为 `1265ff2721d1d39237647129d72a6a99d62cb51ee18f2160dae70909dfbe8f72`，D409 可执行文件 SHA-256 为 `107db27d3acccb4b16124948d6a169cc02537f22a7c19da769b291149f08e840`。

同一 Candidate 的 D404 与 D409 hosted-only ASan 各固定执行 20 次，均完成 101 项，没有 sanitizer 报告。ASan 结果不改变两组标准 EXE 固定复跑的失败结论。现有证据继续把崩溃区间限定在子项详情切回父项后的下一步，尚未定位首次无效访问或堆写坏位置。已准备在匹配 PDB 的 Actions 构建上执行外部异常捕获和高频 HeapValidate 检查点。

上述固定复跑使用原构建和五个新建合成数据目录。原始九套件、`windows/drag-test.c` 与产品 GUI 源文件均未修改。该次 Candidate 的完整归档与报告保存在 `evidence-readbacks/46503042624-windows/` 和 `outputs/MyTodo-D4-09-CI/659f107c919b64b28d2080b17e8c9e52093a6fca/46503042624-a1/`。

## D403 触摸失败记录

D403 原始 UI 回归为 57/58。唯一失败 `android-touch-subtask-order-immediate-close` 发生在拖动处理器运行前。原始轨迹记录单次 `ACTION_DOWN` 后，190 次观测中 WebView 收到 0 个触摸事件，丢弃数为 0。DOM 手柄仍连接并通过目标位置命中检查，页面保持焦点。投递失败的具体边界仍待定位，不把它记为产品拖动处理器回归，也不以当前证据宣称已修复。

## 固定 ASan 诊断

工作树新增 `tests/d4-09/windows/windows-asan-drag.mjs` 和两个候选工作流步骤，使用同一 SHA 构建的 D404、D409 标准 EXE、九套报告与源文件，仅在 GitHub 托管 Windows x64 Actions 内构建隔离的 `/fsanitize=address` 诊断 EXE。每个变体固定运行 20 次，分别保存 synthetic 数据、完整 stdout/stderr、编译器和 PDB、运行时、崩溃信息、摘要及 SHA-256 清单。

`46152102454` 对应的提交 `e7af77263376c1722fa667b3f6458b941bb35b15` 尚不包含这两项未提交的 ASan workflow/script 改动，因此该轮没有 ASan 观测。新 SHA 必须单独运行并逐项读回 ASan 归档。有限次无报告只能作为仪器版本的有限观测，不能关闭历史访问冲突。

本诊断不关闭任何历史访问冲突或堆损坏记录，不改变生产准入、真实数据、同步、签名、升级身份或原测试结论。所有产品构建、测试与运行继续只在授权的 GitHub Actions 执行。

## Full PageHeap 补充诊断

待下一同 SHA Actions 结果核验。独立 Windows 符号诊断在保留原九套及 20 次外部异常观测后，使用同一 D409 候选 EXE、匹配 PDB 和原始九套报告执行固定五次旧拖动。每次只使用 RUNNER_TEMP 下的新建合成数据与渲染目录。

诊断只从 `%ProgramFiles(x86)%\Windows Kits\10|11\Debuggers\x64\gflags.exe` 查找 64 位 GFlags，不采用 PATH 中的同名程序；记录工具可用性、版本、文件 SHA-256、每次 `gflags /p /query` 原始输出，以及 IFEO 中该 EXE 子键是否存在、全部值类型/内容和子键名。每个 GFlags 子进程有界等待，stdout/stderr 读取也有期限，超时、残留进程或不完整输出均保留为失败证据。仅对 `MyTodo-D408-Candidate.exe` 这一个映像名请求 `/p /enable ... /full`。启用后同时保留 GFlags 查询与 IFEO 快照，并检查 Full PageHeap 的页堆标志后才运行拖动。GFlags 不存在或启用状态不能核实时，写出 unavailable/failure 回执，不下载或安装工具，也不把未启用的执行记录成 PageHeap 结果。

五次进程结束后，脚本对该映像键请求 disable，再按前置快照逐值恢复，复核键存在性、值类型/数据、子键名和 GFlags 查询结果。恢复同时比较 IFEO 键存在性、子键名和值类型/内容，并要求恢复后的 GFlags 查询 stdout/stderr SHA-256 与原始查询一致。清理失败会使诊断失败并保留恢复前后证据。此仪器仍只提供特定构建、固定次数和合成场景的观测；真实违规位置、历史故障根因和产品验收结论以新 SHA 的原始转储、运行回执及完整回归为准。
## 2026-11-30 — 8235142 Back 边界读回

诊断 46447386123/a1 的官方 artifact 15394155214 已核验 SHA-256 66153116662e3e922b102c803a2faf1b303b9b5683375a0627a1fa1bae8ce004 与 ZIP CRC。原始候选可执行文件的匹配 PDB 20/20，九套原生回归通过，固定拖动 20 次中 10 次完整通过、10 次以 0xC0000374 退出。

临时堆检查点可执行文件和 PDB 与本轮回执匹配，原测试文件 SHA-256 efcc5f3beb60721349730e0675a998a2e42cdd19a62536400e501d80ab8e020b。20 次中 9 次以 0xC0000374 退出，10 次完成 101 项，1 次以 0xC0000005 退出。所有已记录的 CRT HeapValidate 检查点均为 valid，没有捕获到首次损坏检查点。九次堆异常分别发生在 83、87 或 92 项输出后，包含父子返回之后和后续界面动作阶段，因此该探针没有证明 ui_back 是堆覆盖写入点。

第 20 次访问冲突在 back-after-command-handler 检查有效之后、after-child-back 检查之前发生。事件记录把指令地址映射到 user32.dll+0x165fd。该次访问冲突发生时测试 BM_CLICK 尚未返回，现有观测尚不能解释其他九次 0xC0000374。同一 SHA 的临时 Full PageHeap 检查因托管 runner 未找到 GFlags 而未执行，WER 注册表配置恢复回执通过。

独立读回：evidence-readbacks/D409-8235142-46447386123-heap-probe-readback.json。

下一轮仅在 RUNNER_TEMP 改写冻结测试副本中 Back 的输入调用，使用同步 WM_LBUTTONDOWN/WM_LBUTTONUP 消息替代 BM_CLICK，保留产品 GUI、详情逻辑与原始测试文件字节。两组仍使用独立回执、匹配 PDB、九套件回归与固定 20 次异常观测。该差异实验用于判断按钮触发路径的影响，不预设其会修复堆损坏。

## 2026-12-01 — 61ab44c/5b6f031 Back 输入路径对照

提交 61ab44c 的 hosted 对照归档 15397197808 已核验官方 SHA-256 6f64f571135539385f65c223cec0f3577a9d0cd67db1a085e98da93f2be3f4f0 与 ZIP CRC。三种构建均完成九套原生回归，PDB 各自匹配 20/20。原始无检查点构建 20 次中 5 次 0xC0000374。BM_CLICK 检查点组为 11 次 0xC0000374、9 次完整通过。同步 WM_LBUTTONDOWN/WM_LBUTTONUP 组为 10 次 0xC0000374、10 次完整通过。鼠标消息组没有复现此前的 0xC0000005。两组所有已记录的 CRT HeapValidate 检查点都有效，分别有 15/20 和 13/20 次到达最后一个固定检查点。差异不足以证明输入路线改变堆损坏发生率或给出覆盖写入位置。

第一版把“堆检查点组有预期异常”误当成不能进入鼠标对照，因此工作流跳过了鼠标组。检查官方步骤记录后，已于 5b6f031 改为检查 continue-on-error 步骤结论，并同时要求构建和九套回归通过。该修正后的 5b6f031 新 Actions 已完整执行三种构建及两条带检查点路径，原件与鼠标消息对照均保留。

两种输入路线的堆检查点都在 Back 返回及紧随关闭/刷新边界时有效，堆损坏通常稍后在 drag-regression 的其他用例运行期间才被系统检测。为缩短检测窗口，下一提交会在仅供 Actions 构建的临时 drag-test 副本中，于 Back fixture 激活检查后对每条 verify() 断言再调用 HeapValidate，并在回归清理后再检查一次。此适配器仍不修改产品 GUI、详情逻辑或冻结的原始测试文件。该步骤将继续保留 20 次固定执行和匹配 PDB。

## 2026-12-01 — c9c3cf4 高频堆检查与 ASan 前置失败

Candidate `46459577621/a1` 的 D409 原始九套件报告显示 `legacy-drag` 通过，D409 独立固定补充拖动 5/5 次均完成 101 项且退出码为 0。D404 的独立固定补充拖动为 4/5，第 5 次在第 85 项子详情返回断言后以 `0xC0000005` 退出。D409 新 UI 两 DPI 各 24/24，timer-history 两 DPI 各 10/10。原始拖动观测未配套 PDB，因此这些固定次数通过不关闭先前访问冲突记录。

D404 与 D409 的固定 ASan 步骤在 SHA `a476c729d6d6523b25cdb6a265552846e74b94f3` 构建前被来源哈希门禁拒绝，提示 `scripts/build-windows.mjs` 与固定值不同；该 SHA 没有 ASan 构建或 ASan 拖动执行。此前将 ASan runner 的固定值更新为 `47699407923aa95cf5eae442c018cd81a619d3cad36a66df337f4b65139a47bb`，但该值对应的构建器已被后续 Debug CRT 诊断改动替代。已重新复核当前标准构建器的候选源清单、D404/D409 条件定义及 `/O1`、`/MT` 编译选项，并把 ASan runner 的固定值更新为当前文件 SHA-256 `b56fcd349d23a7131f3f04718147957869a8518e6f934ebeb5bba673b41aaed5`。等待新 SHA 的托管 Actions 验证。

逐断言 CRT 堆探针作业 `46459577847/a1` 已结束，官方作业因固定 20 次诊断中存在失败而以 failure 收尾。原始报告和逐检查点回执待下载与独立读回后，才能记录各类异常、首个无效堆检查点和对应测试断言。当前不把作业状态或补充五次通过视为根因结论。

## 2026-12-01 — c9c3cf4 逐断言探针独立读回

官方 artifact `15399651804` 的 SHA-256 `792b79f7845e918ddd55a2dd86f29b10fd539fa83cab9c9b11e9e4f9336fb267` 与官方 digest 一致，ZIP CRC 检查通过。四种构建各执行 20 次，四组 PDB 均匹配 20/20；产品源码插桩标记均为 `false`，三个探针变体只对 RUNNER_TEMP 中的测试副本启用诊断测试插桩。原始 `windows/drag-test.c` SHA-256 与冻结值一致。

| 执行组 | 正常完成 | `0xC0000374` | `0xC0000005` | 首个无效堆检查点 |
|---|---:|---:|---:|---|
| 原始拖动 | 8/20 | 12/20 | 0/20 | 不适用 |
| 固定 Back 检查点 | 8/20 | 10/20 | 2/20 | 未观察到 |
| 同步鼠标消息加 Back 检查点 | 11/20 | 9/20 | 0/20 | 未观察到 |
| Back 后逐断言检查 | 13/20 | 7/20 | 0/20 | 未观察到 |

固定检查点组的 20 次已记录 `HeapValidate` 结果均为 valid。逐断言组所有已记录检查也为 valid；其中两次异常发生在 Back 探针启用前，其余失败运行到达的最后检查点仍为 valid。当前证据缩小了故障观察窗口，但没有定位最初的堆写坏位置，产品堆损坏问题仍未关闭。独立读回报告 `evidence-readbacks/D409-c9c3cf4-46459577847-heap-probe-readback.json` 保存了四组逐轮结果、报告和事件日志 SHA-256。

Full PageHeap 因 hosted runner 缺少 GFlags 而 unavailable，未下载或安装工具。WER LocalDumps 注册表恢复回执为 restored，errors 为空。

## 2026-12-01 — D409 高频堆检查读回与 ASan 扩测

提交 `c9c3cf498124143d23e18b16508c5c841df470cc` 的官方诊断 artifact `15399651804` 已通过官方 SHA-256 和 ZIP CRC 核验。四种构建各固定执行 20 次，PDB 均匹配 20/20，冻结 `windows/drag-test.c` 字节与基线一致，产品源码插桩标记均为 false。原始拖动 8/20 完成、12/20 以 `0xC0000374` 退出；固定 Back 检查点组 8/20 完成、10/20 堆损坏、2/20 访问冲突；同步鼠标消息加 Back 检查点组 11/20 完成、9/20 堆损坏；Back 后逐断言检查组 13/20 完成、7/20 堆损坏。各组所有已记录的 `HeapValidate` 结果均有效，没有捕获首次无效检查点。此轮缩短了异常检测窗口，但没有定位最初破坏堆的写入。

`fd8b2f6aa5ad26fa6d4e7b54f290fcd51659680a` 的 Candidate `46472141609/a1` 已完成并失败，唯一失败 job 为 Windows 原生回归。D404 原九套件中 8/9 通过，`legacy-drag` 在第 85 项后以 `0xC0000005` 退出；独立补充拖动 4/5 完整通过，1/5 在同一父子返回断言后发生访问冲突。D409 原九套件 9/9、补充拖动 5/5 完整通过。D404 与 D409 ASan 各固定 3 次、各 3/3 完成 101 项且没有 sanitizer 报告。Android、Web、D409 UI、Design 与冻结 C0 job 均成功，C0 `46472141643/a1` 和 Design `46472141941/a1` 官方结论为 success。ASan 观测与 D404 原始失败仍分别记录，历史失败未解决。

下一轮只把 hosted-only ASan 拖动诊断的固定次数从 3 增至 20，覆盖 D404、D409 两种隔离构建。每轮继续使用全新合成数据与渲染目录，保留完整 stdout/stderr、转储及哈希，不重试失败项。此调整用于提高捕获 sanitizer 报告的机会，不改变产品源码、标准构建、原九套件或生产准入状态。托管 runner 未安装 GFlags，Full PageHeap 仍 unavailable；WER 注册表恢复回执保持逐轮核验。

## 2026-12-01 — 5f196bb 高频 ASan 与跨端读回

提交 `5f196bb029583252fb23e2a21fda61148764d5cf` 的 ASan 官方归档已核对 GitHub digest、ZIP CRC 和 1,098 个内部文件散列。D404 与 D409 各固定执行 20 次，均为 20/20 次完成 101 项检查、退出码 0，未出现 ASan 报告。诊断回执明确标记 `originalFailureResolved=false`，原生间歇性故障仍未关闭。

同 SHA Candidate `46482302719/a1` 以 failure 结束。D404 Windows 原九套全部通过。独立补充五次拖动中第 2 次在“子事项详情替换父事项并保留返回路径”断言后以 `0xC0000005` 退出，其余四次通过。该补充运行没有匹配 PDB。D409 原九套 9/9 通过，补充拖动第 5 次在相同父子返回断言后以 `0xC0000005` 退出，其余四次通过。D409 UI 在 96/144 DPI 各 24/24，计时历史各 10/10，Android D409 UI 32/32。Android 原回归 57/58，唯一失败为 D403 `android-native-timer-real-buttons-pause-resume`，错误为 `Native start button`。Web、D405、源码准入和 domain 检查通过。

同 SHA Design `46482299616/a1` 的六份平台报告共 96/96，130 个截图散列已核验。冻结 C0 `46482299515/a1` 结论 success，独立读回通过 78 个用例、936 次执行和比较、702 条来源链、15,717 个 payload 文件散列及 176 个 lifecycle 文件散列，0 错误。C0 结果仅证明其冻结矩阵通过，不改变 Candidate 的失败结论。

上述观测显示 ASan 执行干净与标准 EXE 间歇性访问冲突同时存在。当前未定位最初破坏堆的写入位置；不以 sanitizer 通过、单次拖动通过或 D409 子集通过认定问题解决。Full PageHeap 仍因 hosted runner 缺少 GFlags 未执行。


## 2026-12-01 — 2c6cebb 当前候选与直调对照

Candidate 46493839387/a1 的 D404、D409 原始九套均通过。D404补充拖动第1/5次、D409补充拖动第5/5次均以 0xC0000005 退出，其余各四次通过。D404 与 D409 hosted-only ASan 各20/20次完成101项且无 ASan 报告。Windows补充诊断仍失败，Candidate 保持 failure。原始和诊断归档各自绑定官方 artifact digest 并通过 ZIP CRC。

新增的直调控制由 hosted Windows Actions 从冻结 drag-test 副本生成，不改 GUI、详情实现或原始测试文件。它在同一 STA 测试线程直接调用 detail_save(0) 与 ui_back()，绕过 Back 按钮消息分派，使用匹配 PDB 固定运行20次并记录异常。该差分用于检查同步按钮命令派发是否参与访问冲突，目前尚未运行，不构成根因结论。

同 SHA D409 Android UI 31/32。唯一失败在412宽度 gestural 的 U08，Home 手势后8秒未观察到 Activity 失去窗口焦点；其余三配置各8/8。错误来自 actual system Home removes app focus 断言，截图及27份原报告的独立读取没有归档错误。Android原始保留回归 job 通过。


Android Home 手势诊断补记：SHA 2c6cebb 的失败轮有12个被系统接受的触摸事件，但 dumpsys window 在手势前后均显示 Activity 持有窗口焦点。该轮尾段上滑速度为2,745 px/s。相同 360px 手势导航配置的通过轮尾段速度为4,000 px/s。下一次只把 hosted D409 UiAutomation MOVE/UP 注入间隔由16ms改为8ms，其余坐标、10步轨迹、一次注入和无按键回退保持一致，以检验 Home 识别的速度门槛。产品代码未作改动，结果待新 SHA Actions。

## 2026-12-01 — 8db153c 完整读回与逐断言诊断

Candidate `46516968380/a1` 结论为 failure。18/18 官方 artifact 的 SHA-256 与 ZIP CRC 均通过。唯一失败 job 是 `windows-native`，失败步骤为五次固定旧拖动补充诊断。Windows D409 UI、Web、Android、domain 和源码准入 job 均通过。Android D409 四配置报告为 32/32，包括 412px gestural 的 U08 Home 手势。该手势回执包含 12 个被接受的 MotionEvent，请求时长为 88ms。

Design `46516968571/a1` 六份报告共 96/96。冻结 C0 `46516968836/a1` 成功，独立读回 78 个用例、936 次执行与比较、702 条来源链、15,727 个 payload 散列和 176 个 lifecycle 散列，0 错误。Candidate 失败结论保持有效。

Windows 诊断 `46517040639/a1` 的官方归档 SHA-256 为 `3084baaabb86896618668da07991f859c365912bfe2cc446407f3fded4039536`，ZIP CRC 通过。五种匹配 PDB 构建各执行 20 次。原始拖动 11/20 次以 `0xC0000374` 退出，直接调用 Back 组 10/20 次堆损坏，BM_CLICK 逐断言组 10/20 次堆损坏，普通 BM_CLICK 检查点组 5/20 次堆损坏、1/20 次访问冲突、1/20 次探针 fail-fast，其余 13 次完成 101 项检查。鼠标消息加逐断言组 12/20 次堆损坏。只有普通 BM_CLICK 检查点组的一次 `HeapValidate` 返回 corrupt，发生在第 5 次 `after-child-back`。其它组记录的检查点均有效。消息路径与直接调用路径的异常率相近。

Full PageHeap 因托管 runner 缺少 GFlags 而 unavailable，未下载或安装工具。IFEO/注册表恢复回执为 `restored=true` 且无错误。现有异常阶段和检查点仍未定位最初写坏堆的位置。

下一诊断加入 hosted-only Debug CRT 变体。该构建复用现有 Windows 源清单，使用 `/MTd`、`_CRTDBG_MAP_ALLOC` 与强制包含 `crtdbg.h`，在冻结拖动夹具的逐断言和 Back 边界调用 `_CrtCheckMemory`。同一 SHA 的标准构建、原九套和匹配 PDB 归档继续保留。诊断只在 GitHub Actions 运行，临时源适配器将冻结 `windows/drag-test.c`、`gui.c` 和 `detail.c` 的原始 SHA-256 写入回执。Debug CRT 会改变分配布局与时序，结果作为该仪器构建的单独观测。

### 2026-12-01 Debug CRT 报告配置构建失败

SHA `a476c729d6d6523b25cdb6a265552846e74b94f3` 的官方 Windows 诊断 artifact `15431238918` 已核对官方 SHA-256 和 ZIP CRC。Debug CRT 临时源回执确认冻结 drag-test、GUI 和详情源码散列均匹配，且 `productLogicModified=false`。但 `d409-crt-heap-probe/build.log` 在临时 `gui.c`、`detail.c` 和 `drag-test.c` 的第 3 行出现 MSVC C2297/C2198。原因是将 `_CRTDBG_FILE_STDERR` 句柄作为 `_CrtSetReportMode` 的位标志使用。Build step 虽以 `continue-on-error` 保留后续诊断，编译实际失败，九套件和 20 轮 Debug CRT 诊断均 skipped。本 SHA 没有产生 Debug CRT 检查结果，也没有新的堆损坏边界证据。

已在测试源适配器中改为分别设置 `_CrtSetReportMode(..., _CRTDBG_MODE_FILE)` 与 `_CrtSetReportFile(..., _CRTDBG_FILE_STDERR)`。此修正待静态准入刷新、发布和新 SHA GitHub Actions 编译/运行。此前标准与 HeapValidate 诊断结果继续保持独立，不能用该次工具构建失败推断产品缺陷。

### Hosted 浏览器 DevTools 文件瞬时占用

同 SHA Candidate 的 Windows 原浏览器步骤在 0 个用例执行后，读取 Chrome 新建的 `DevToolsActivePort` 时遇到 `EBUSY`。该旧测试文件属于冻结源，因此通过 D4-09 工作流适配器处理：仅当 Windows 报告的 source/run/attempt 匹配当前 Actions、状态为 failed、执行数/通过数/失败数全为 0，且首错精确以 `Cannot inspect Chrome DevToolsActivePort: EBUSY:` 开头时，保留首次报告、启动日志、配置目录和截图，再用全新输出目录调用原封不动的浏览器测试一次。成功包使用重跑报告目录，失败原件同时进入 artifact。其他错误和任何已执行用例的失败均不重试。新 SHA hosted browser 回归待验证。

## 2026-12-01 — Debug CRT 逐断言变体待托管验证

在现有逐断言鼠标消息变体上新增 hosted-only Debug CRT 构建，隔离使用 /MTd、_CRTDBG_MAP_ALLOC 和 /FIcrtdbg.h，在 Back fixture 激活后对每条断言执行 _CrtCheckMemory。标准候选及既有 /MT 检查点构建不改变。构建回执绑定适配测试源、GUI 和详情源哈希，诊断输出保留逐次检查状态与匹配 PDB。

静态检查已完成：Node 语法通过；ruamel.yaml 以 YAML 1.2 解析工作流成功，31 个步骤 ID 唯一；git diff --check 通过。Debug CRT 编译和运行尚未执行，等待新 SHA 的 GitHub Actions。无结果前不确定首次损坏位置。

## 2026-12-01 — cd82229 Debug CRT 逐断言独立读回

SHA `cd82229cb7594ba09770057ff1c890c09cb7353d` 的 Windows 诊断 artifact `15434159566` 已通过 GitHub 官方 SHA-256 和 ZIP CRC。隔离 `/MTd` Debug CRT 构建成功，九套原生回归全部通过，EXE/PDB 在 20/20 轮中匹配。固定旧拖动 20/20 轮均以 `0xC0000374` 退出。仅 9 轮产生 `_CrtCheckMemory` 检查回执，共 237 条，全部为 valid；未观测到 CRT corruption，也未定位首次损坏边界。完整独立读回保存在 `evidence-readbacks/D409-cd82229-46535992452-debug-crt-readback.json`。

同 SHA 的 Windows D409 UI 在 96 DPI 的 N409-12 长备注快照阶段遇到 `WM_GETTEXT`（消息 13）两秒超时，144 DPI 的 24/24 项通过，两种 DPI 的计时历史各 10/10。15ff62c 的同类 96 DPI 报告为 23/24，失败原因是 `Text read timeout`，窗口文本和清理快照均超时。驱动等待上限由 2 秒调至 5 秒，等待新的同 SHA Actions 验证。

后续 hosted-only 对照在逐断言 Debug CRT 测试变体上单独启用 `_CRTDBG_CHECK_ALWAYS_DF`，使 CRT 在每次分配和释放时检查堆。保留 `/MTd`、冻结产品/GUI/详情源码及匹配 PDB。该次只改变自动检查频率，暂不启用延迟释放，以便把结果归因到分配/释放边界检查。

15ff62c 的复核也确认 96 DPI N409-12 原始报告为 23/24，失败消息是 `Text read timeout: 2687558 msg=13`，清理阶段的另一个窗口文本读取也超时。144 DPI 为 24/24。失败报告、窗口读回和截图仍保存在对应的官方归档中。5 秒读取上限尚待新 SHA 验证。

## 2026-12-01 — c8ce212 Debug CRT 分配检查读回

Candidate `46545067926/a1` 的官方归档已全部收齐并通过官方摘要与 ZIP CRC 核验。Windows D409 UI 在 96/144 DPI 各 24/24，计时历史各 10/10；Android D409 UI 32/32，适配保留回归 58/58。Candidate 仍失败：Windows 原九套 `legacy-drag` 以 `0xC0000005` 退出，Android 原 D403 回归 56/58，失败项为 `android-native-timer-real-buttons-pause-resume` 的 `Native start button` 和 `android-native-floating-selection-lifecycle-copy-paste` 的 WebView Activity 焦点恢复。

Windows 诊断 `46545067790/a1` 的 Debug CRT 构建均有匹配 PDB，固定 20 次。原始拖动 13/20 次以 `0xC0000374` 退出；直接 Back 10/20 次堆损坏；逐断言 Back 5/20 次堆损坏、15/20 次完成；Back 检查点组 5/20 次堆损坏、1/20 次访问冲突、14/20 次完成；鼠标消息检查点组 11/20 次堆损坏、9/20 次完成。另一个仅启用 `_CRTDBG_ALLOC_MEM_DF` 的分配检查组 20/20 次以 `0xC0000374` 退出。异常栈没有定位首次写坏堆的位置，已记录的检查点均为有效。

本轮构建了启用 `_CRTDBG_CHECK_ALWAYS_DF` 的测试副本及匹配 PDB，但没有执行 20 次诊断。原九套件命令误指向不存在的 `tests/d4-04-native-regression.mjs`，因此该步骤在启动前失败；后续门禁又读取该 `continue-on-error` 步骤的 `outcome`，导致诊断跳过。已改为调用实际存在的 `scripts/d4-04-native-regression.mjs`，并根据其步骤 `conclusion` 继续诊断。此工作流修正和 Check-Always 结果待新 SHA 的 GitHub Actions 验证。


## 2026-12-01 — 2c3f03f 诊断归档读回与 PageHeap 后备路径

Windows 诊断 `46556500566/a1` 官方归档 SHA-256、ZIP CRC 及 3,882 个运行输出文件均已核验。七种模式每种固定执行 20 次，匹配 PDB 均为 20/20：原始组 9 次完成、11 次以 `0xC0000374` 退出；直接 Back 组 6 次完成、14 次堆损坏；鼠标消息组 7 次完成、13 次堆损坏；逐断言 HeapValidate 组 10/10；逐断言 Debug CRT 组 1 次完成、19 次堆损坏；`_CRTDBG_CHECK_ALWAYS_DF` 组 0/20 完成；高频 HeapValidate 组 7 次完成、12 次堆损坏、1 次 `0xC0000005`。所有已记录的 HeapValidate 与 CRT 检查均为 valid，没有捕获首次无效检查点。匹配 PDB 的符号栈在 `query_rows`、列表绘制、Undo 记录读取及 cJSON 分配/解析路径上观察到异常。这些是检测位置，不能证明首次非法写入位置。

该运行请求了 Full PageHeap，但托管 runner 未安装 GFlags，原逻辑因此跳过五次 PageHeap 拖动。PageHeap IFEO 原始快照为空，WER 注册表恢复回执为 `restored=true` 且无错误。候选 Android 原回归已另行从官方 artifact 独立读回，为 57/58，唯一失败 `android-touch-and-keyboard-autocomplete`。报告散列、artifact 官方摘要和 ZIP CRC 记录在 `evidence-readbacks/D409-2C3F03F-46556500863-ANDROID-CANDIDATE-READBACK.json`。Design 为 96/96，冻结 C0 读回为 936/936 执行与比较、702 条来源链、15,738 个 payload 和 176 个 lifecycle 散列，0 错误；Candidate 仍为 failure。

新增的 hosted-only PageHeap 后备路径在 GFlags 缺失时只修改目标 EXE 对应的 HKLM64 IFEO 键，保留其他 GlobalFlag 位、设置 `GlobalFlag` 的 PageHeap 位及 `PageHeapFlags=2`，逐值快照并验证后才执行五次合成拖动。结束时精确还原原键和值并比对键存在性，且要求诊断进程已退出。现有 GFlags 路径保持独立。当前只完成静态源码修改，PowerShell 解析、准入清单刷新及下一 SHA Actions 结果待完成，不能记为 PageHeap 已执行或根因已定位。

## 2026-12-01 — PageHeap 外部调试器捕获待托管验证

3251d45 的补充 PageHeap 运行已在 Actions 中启用并恢复目标 EXE 的 IFEO 配置，但五次固定拖动仍发生访问冲突。下一轮会在同一 PageHeap 配置生效期间，用已有 `legacy-debugger.exe` 对同一 EXE 再执行五次；每轮核验当前构建的 PDB，并保留首个访问冲突、线程上下文、调用栈和转储。原始五次复跑、补充调试器复跑和注册表恢复分别记录，调试器新增报告不会覆盖原报告或把失败改记为通过。此扩展尚未经过 Actions 验证。

## 2026-12-01 — 725dde3 工作流参数续行缺失

`46580826913/a1` 已终态 failure。该 SHA 的候选还在 Windows/Android 遗留回归上失败。诊断步骤虽然显示 GitHub Actions `conclusion=success`，但步骤配置了 `continue-on-error`。原始日志精确记录参数检查失败 `Full PageHeap diagnostics require the existing matching-symbol external debugger.`，源自参数必填检查，定位于调用处的 PowerShell 续行符遗漏。独立读取官方 artifact SHA-256 与 ZIP CRC 后，确认压缩包没有 PageHeap 输出目录、PageHeap manifest 或调试器报告。因此这次没有启动 PageHeap 拖动，也没有在 PageHeap 路径修改 IFEO。工作流已补上续行符。新 SHA Actions 需要验证实际参数绑定、五轮匹配 PDB 调试器报告和配置恢复回执。

同 SHA Candidate `46580710483/a1` 的 Android UI 四配置为 31/32。唯一失败发生于 412px gestural 的 U08 system Home。全部 12 个物理 MotionEvent 被接受，但 Home 没有使 Activity 失去焦点。此前 `835d43c` 使用 16ms 间隔的 Home 输入回执通过，`659f107` 的 8ms 间隔虽被设备接受，却以更高速度发生此焦点失败。因此新候选恢复 16ms 步进，并在同源模拟器回归中重新核验实际 Home 回执。Android D408 通知原套件另有一次 `actions` 数组为 null 的历史失败，保留待复现与归因。

## 2026-12-01 — 232431a PageHeap 异常仍未定位

Windows 诊断 `46587634458/a1` 的官方 artifact `15457949690` SHA-256 为 `7847f82a867dfae8d52ec6484167e670b8089ba9c935bbaee8993b76dd81d72d`，ZIP CRC 通过。IFEO PageHeap 后备配置实际启用，外部调试器对固定拖动执行 5/5 次，均以 `0xC0000005` 退出；对应构建的产品 PDB 5/5 匹配，完整原生九套回归通过。每轮首发和再次派发访问冲突各生成转储。注册表恢复回执为 `restored=true`、错误数为 0，原 IFEO 键已删除并与运行前不存在状态一致。

模块事件包含产品 EXE 和 user32.dll 的可用模块信息，产品 PDB 与行号均已加载。但五轮所有记录栈帧的 `module`、符号和源码行均为空；异常 RIP 为 `0x7ffcd92a1d61`，模块枚举中 user32.dll 基址为 `0x7ffcd9200000`。当前证据仍未解析到产品代码帧，不能据此归因或认定详情销毁流程为根因。逐轮事件与转储的独立摘要保存在 `work/d4-09/evidence-readbacks/232431a7f8-pageheap-readback.json`。候选的标准 D409 固定拖动另有 4/5 次通过、1/5 次访问冲突，Windows D409 UI 两种 DPI 各 24/24。

## 2026-12-01 — 下一轮只读帧解析诊断

下一轮将保留同一产品构建、PageHeap 配置与固定输入，只为每个异常帧增加模块基址解析结果和 DbgHelp 返回错误码，以区分模块地址查找失败与异常线程栈展开失败。继续保留 PDB 身份、转储、异常上下文和精确 IFEO 恢复校验，不改变产品源码或冻结的 drag-test。上述新增观测仍待同 SHA Actions 验证。

## 2026-12-01 — 5a36cf1 双路径帧查询读回

Windows 诊断 `46604715431/a1` 官方 artifact `15469491020` 为 118,278,920 bytes，SHA-256 `e74e07e2e6d04d85a60bbeca6cd3c9bdcfcbcc4e3af0835d321529bb40494eef`，官方摘要、ZIP CRC 和源/run/attempt 身份均已核对。原生九套在每个诊断构建上均通过，匹配 PDB 20/20。五轮 Full PageHeap 均为 `0xC0000005`，每轮首次和再次派发异常均写入转储，PDB 身份匹配，捕获错误为零。IFEO 完整页堆配置恢复前后快照完全一致，`restorationVerified=true`，进程已退出。

该次 `SymGetModuleBase64` 对崩溃帧均未返回基址，按异常地址查询 `SymGetModuleInfo64` 得到 Win32 错误 126。官方调试事件同时明确记录已加载 `user32.dll` 的基址和映像大小，异常 RIP 位于该模块映像范围内。此前按查询返回的零基址执行的基址查询没有测试已记录的真实模块基址。因此本轮指出的是模块范围映射路径不一致，尚未解析到产品栈帧或首次堆损坏位置。

下一版诊断器保存加载事件中的有效模块区间，在异常帧和 `StackWalk64` 模块回调中将地址映射到已记录基址，并查询该真实基址的模块信息。仍保留原五轮、转储、匹配 PDB 和 IFEO 精确恢复条件。此项仅为 hosted debugger 诊断改动，尚待下一 SHA Actions 验证。

## 2026-12-01 — d7211e3 PageHeap 调用栈读回与按钮修复候选

Windows 诊断 `46617231756/a1` 的官方 artifact `15472624387` 为 117,803,847 字节，官方 SHA-256 与本地文件一致，5172 个 ZIP 条目的 CRC 全部通过。PageHeap 五轮均实际执行，五轮都以 `0xC0000005` 退出，匹配 PDB 5/5，每轮保留两个转储和 42 帧。IFEO PageHeap 恢复、注册表恢复及诊断进程退出检查均通过，错误数为零。独立摘要位于 `work/d4-09/evidence-readbacks/D409-D7211E3-WINDOWS-PAGEHEAP-READBACK.json`。

五轮栈均经过 `control_proc`（`theme.c:111`）、`selection_checks`（`drag-test.c:101`）和 `drag_regression`。触发断言是新详情替换旧详情后，通过 `BM_CLICK` 关闭新详情。证据支持按钮通知期间同步销毁详情窗格是主要假设，但尚未证明首次非法写入位置。

当前未提交的 Windows 候选将按钮 ID 550 至 553 的返回、删除、关闭和面包屑命令先暂存，并在按钮默认过程 `DefSubclassProc` 返回后重放原始 `WM_COMMAND`。保存、添加子任务及表单控件命令保持原路径。该改动尚未编译或由 GitHub Actions 验证，旧候选失败仍保持打开。

## 2026-12-01 — fea4736 Check-Always 与 PageHeap 最终读回

Windows 诊断 `46712672652/a1` 对应 source `fea47367b1f36ca1b315d2b51e5cf292258319d8`。官方 artifact `15531897386` 为 94,427,088 bytes，SHA-256 `9f92a1fb9713383e4e776ace39d709746799ad3639aa12e0209fb35c2f234574` 与官方 digest 一致，5,263 个 ZIP 条目的 CRC 均通过。原生九套件通过。普通堆/Debug CRT 变体的固定诊断完成 20/20；Full PageHeap 的五次固定拖动均完成 101 项、退出码为 0，匹配 PDB 5/5。IFEO 配置恢复精确通过，未发现页堆损坏或原始访问冲突。

启用 `_CRTDBG_CHECK_ALWAYS_DF` 的步骤请求 20 次，60 分钟步骤时限内执行 19 次。19 次都在 180 秒子进程时限结束，退出码为 `0x5B4`（`ERROR_TIMEOUT`）。每次冻结拖动测试第 95 项 `styled order actions undo without changing task fields` 明确失败，另外记录到 96 条 PASS。失败后的 `app.db.error` 为空。每轮仍继续到 `after-verify-097`，截至该处记录的所有 `_CrtCheckMemory` 检查点均为 `valid`，`crtCorruptionStage` 为空，随后在完成其余测试前超时。第 20 次没有启动，因为该步骤已达 60 分钟上限。

该结果同时包含一项重复断言失败和后续子进程超时，不能简化为单纯运行变慢，也没有 CRT 堆损坏检测结果。失败发生在隔离的 `/MTd`、Check-Always 测试构建中，尚未查明断言失败与该诊断配置的关系。标准 Debug CRT 的 20/20 和 Full PageHeap 的 5/5 通过结果仍分别成立。没有证据定位首次非法写入位置，也不能据此认定原间歇性堆问题已解决。逐轮摘要与官方归档身份记录在 `work/d4-09/evidence-readbacks/fea47367b1f36ca1b315d2b51e5cf292258319d8/WINDOWS-CRT-READBACK.json`。

## 2026-12-02 — 1ff4096 Android Home 调度停顿探测

Candidate `46733430468/a1` 在 412px gestural 的 U08 失败，整体 31/32。独立读取官方 Android 归档后确认该手势的 12 个事件全部被系统接受，请求时长 176ms。412px 轮在 y=268 到 y=198 的末段出现 128ms 事件间隔，测得尾段速度约 875px/s，Activity 仍持有窗口焦点。相同提交的 360px gestural 轮该段用时 43ms，速度约 3,256px/s 并通过。屏幕尺寸与手势起终点配置一致，调度停顿是待验证因素，尚不能据此确认根因。

下一候选只将十个 MOVE 点从线性采样改为 cubic ease-in 轨迹，末段加速。保留起终点、单次触摸序列、12 个事件、16ms 最低事件间隔、无补发和无按键回退。回执标记轨迹类型，独立校验器逐点验证采样坐标。修改仅在托管 UI 测试夹具中，产品代码未变。新 SHA Actions 读回之前，失败继续保持打开。

## 2026-12-02 — bfa81f4 D409 Home rerun

Candidate 46743436878/a1 on source bfa81f4de5acfbeb9b31615c4b8406e37dc522b5 passed all four Android size/navigation combinations at 8/8. The 412px gestural U08 Home case accepted all 12 injected events and the system launcher became foreground. Its sampled final velocity was about 6,971 px/s, with trajectory-coordinate error below 0.001 px. This hosted rerun supports the cubic ease-in input change. It does not adjudicate the separate D403 template-restore failure or the Windows heap diagnostic.

Windows diagnostic 46743742248/a1 is still in progress in the Debug CRT allocation/free phase. No final diagnostic result or artifact is available yet.
