# D4-09-14：Windows 堆损坏固定诊断

更新：2026-11-29，Asia/Shanghai。

## 已保留的云端现象

Candidate `46152102454 / attempt 1` 已完成并失败。D404 原始九套中 `legacy-drag` 以 `0xC0000374` 失败，十项启动隔离守卫全部通过。归档绑定的 D404 EXE SHA-256 为 `c5cd052083bbb14bad130fa3137c2e22ee4a68e86028544cbce6cf97c1c276ac`。五次固定旧拖动有四次完整完成 101 项检查并退出码 0，一次以 `0xC0000005` 退出。

D409 使用的 EXE SHA-256 为 `0a25b7854c6fc40240320ef08ae6c4d3706f83da4b142b1bd0d828f0d390d726`。五次补充拖动有三次完整通过、两次以 `0xC0000005` 退出。两份原始诊断归档分别是 `15265239154-d409-legacy-drag-diagnostics-46152102454-1.zip`（D404）和 `15265174480-d409-legacy-drag-diagnostics-d409-46152102454-1.zip`（D409）。这些独立观测不替代原套件失败，也没有足够现场定位损坏写入。

同一 SHA 的 D409 原生 UI 与计时历史报告均报告通过。复核实际截图和几何后发现 `TH409-06` 未验证历史行完整高度。96 DPI 最小窗口历史列表客户区高为 23 px，只能看到记录首行，第二行摘要被裁切。144 DPI 对应客户区高为 52 px，截图可见第二行文本，但原报告没有项目矩形是否完整落在客户区内的断言。现有 `windows/d408-timer.c` 在窗口高度不足时把列表窗口高度压到 `U(40)`，其中还包含列表边框和水平滚动条。

候选修复已将该最小窗口列表高度下限提高到 `U(60)`。独立 Actions 测试探针会读取 `LB_GETITEMRECT` 与 LISTBOX 客户区，并在 96/144 DPI 下断言至少完整显示 `U(42)` 高的固定行。此修复尚未由新 SHA 云端运行验证。

## D403 触摸失败记录

D403 原始 UI 回归为 57/58。唯一失败 `android-touch-subtask-order-immediate-close` 发生在拖动处理器运行前。原始轨迹记录单次 `ACTION_DOWN` 后，190 次观测中 WebView 收到 0 个触摸事件，丢弃数为 0。DOM 手柄仍连接并通过目标位置命中检查，页面保持焦点。投递失败的具体边界仍待定位，不把它记为产品拖动处理器回归，也不以当前证据宣称已修复。

## 固定 ASan 诊断

工作树新增 `tests/d4-09/windows/windows-asan-drag.mjs` 和两个候选工作流步骤，使用同一 SHA 构建的 D404、D409 标准 EXE、九套报告与源文件，仅在 GitHub 托管 Windows x64 Actions 内构建隔离的 `/fsanitize=address` 诊断 EXE。每个变体固定运行三次，分别保存 synthetic 数据、完整 stdout/stderr、编译器和 PDB、运行时、崩溃信息、摘要及 SHA-256 清单。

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
