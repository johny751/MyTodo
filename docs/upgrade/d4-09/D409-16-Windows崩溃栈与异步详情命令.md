# D409-16 Windows 崩溃栈与异步详情命令

## 诊断证据

Actions run `46637962384`、attempt 1、source `f427092a1fede8d760f380e4c576ac8056a1f05b` 的原生 PageHeap 诊断归档为 `15485293670-d409-win32-exception-capture-46637962384-1.zip`。下载字节数和 GitHub SHA-256 `3e425fd97f16cbfd6a35b746bb02d264aebc04b5eca18b1f9d0de9b703ea00e0` 一致，ZIP CRC 全部通过。

五次固定拖动均以 `0xC0000005` 退出，异常是对无效地址的读访问。五次的异常指令地址相同，PDB 与诊断 EXE 完全匹配。符号栈从 `user32.dll` 和 `comctl32.dll` 进入 `control_proc`，调用方是 `selection_checks` 的详情关闭检查。五次的原始拖动断言均执行到 82 项，退出前未完成剩余断言。

## 根因与改动

先前的保护在 `DefSubclassProc` 返回后立即重放详情按钮命令，但此时按钮的鼠标消息处理仍在 `control_proc` 调用栈内。详情关闭会同步销毁按钮及其父窗口，因而仍可能在 USER32/Common Controls 清理当前鼠标消息期间破坏控件生命周期。

本轮把详情按钮命令投递为详情面板的私有窗口消息。按钮子类处理完整返回、消息循环再次分派后，详情面板才重放原命令。原始拖动和详情回归断言保持冻结。首次接入拖动适配后，回归发现 `detail.c` 的关闭便签断言也会在投递命令分派前读取数据库。GitHub runner 临时目录适配副本现在同时覆盖 `drag-test.c` 的 Back/Close 与 `detail.c` 的 Close 立即读回，仅在原 `BM_CLICK` 返回后分派私有消息。生成回执绑定两份原始/适配源码哈希、变体、source SHA、run ID 和 attempt。候选、诊断及 ASan 构建只编译各自回执绑定的临时副本，不改动工作树中的测试源码。

同一轮修正 Windows launcher 观察器，允许实际打包目录使用工作流精确保留的 `d4-ui-<runId>-retry` 名称，并继续核验包回执与归档身份。

## 验证状态

Node 语法检查、YAML 1.2 解析、适配器锚点检查、静态源码准入清单和 `git diff --check` 均通过。准入清单当前包含 115 个文件、56 个保护跨度、12 个保留契约和 192 个冻结基线测试文件。本机没有执行 Windows 产品构建或测试。修复结果、固定拖动和原有回归仍须由本分支 GitHub Actions 对提交 SHA 验证。

本候选不改变数据模式、生产数据、同步协议或签名身份。

## 0e79ed7 PageHeap 栈复核

Candidate `46674367993` 的两个 Windows 套件都只在详情 Close 后立即读库处失败。普通固定拖动 5/5 通过，D409 ASan 拖动 20/20 完成。独立 PageHeap 诊断 `46674367890` 仍 5/5 以 `0xC0000005` 退出。

该诊断栈从 `user32.dll`、`comctl32.dll` 到 `control_proc`（`windows/theme.c:110`），再回到冻结拖动测试 `menu_probe`（`windows/drag-test.c:59`）处理取消系统确认框的消息。当前 `windows/task-menu.c` 在按钮 `WM_COMMAND` 中同步销毁包含该按钮的任务菜单窗口。首要假设是按钮默认过程尚未返回时父窗口销毁触发 USER32 控件生命周期错误。候选为每次菜单只接受第一个待关闭动作，并将 WM_CLOSE 投递到消息队列。投递失败时清除动作并保留菜单供重试。

本假设尚未经过 hosted Windows 验证。下一轮需核对原始 101 项冻结拖动回归、PageHeap 重复执行、详情键盘回归与 ASan，并以同一提交 SHA 的报告判断是否解决。

## b76dd4d hosted 准入守卫拒绝

Candidate `46690202399/a1`、Design `46690203399/a1` 与 Windows 诊断 `46690202439/a1` 在产品构建前都被 `tests/d4-09/scope.mjs` 拒绝。报告指出 `windows/task-menu.c` 仍被 scope 守卫按基线冻结文件核验，而该文件已作为本候选的授权实现修改。候选的 Ubuntu/Windows 准入步骤、设计准入步骤和 PageHeap 诊断准入步骤均因此失败，本轮没有产品构建、固定拖动或 PageHeap 新观测。Frozen C0 `46690202422/a1` 通过。

修正将 `windows/task-menu.c` 限定加入 scope 守卫的 editable 列表，并继续由 source-admission 清单逐字节核验该文件。下一提交必须重新通过源码守卫后，才可判断菜单关闭变更和 hosted 详情适配的运行结果。

## 9eae352 hosted 验证读回

Candidate `46693182364/a1`、Design、冻结 C0 和 Windows 诊断均已在 source `9eae3522f4b81b6de6050edecead087235517f4a` 上执行。Windows 固定回归与 ASan 20 次拖动通过。Candidate 总体仍失败，Android 用例 `android-touch-subtask-order-immediate-close` 与 `android-native-flow-template-snapshot-progress-archive` 尚未通过。

Windows 诊断 `46693668802/a1` 的原始套件报告通过，固定拖动完成 101 项检查。Full PageHeap 已实际启用，五次独立拖动均以退出码 0 完成全部 101 项，没有失败行；五次调试会话均加载匹配 PDB。IFEO 配置恢复核验通过，运行期间没有留下转储文件。此结果说明本轮未能在该固定回归和 PageHeap 条件下复现访问冲突，尚不能据此认定根因已证明。

同一诊断中的 `_CRTDBG_CHECK_ALWAYS_DF` 固定检查原定 20 次。完成的 16 次均耗时约 150 秒，且各自通过 101 项检查。步骤设置的 40 分钟时限先于剩余 4 次完成而中止，因此 `Retain original and diagnostic failure outcomes` 将 `crt_check_always_diagnostic` 记录为唯一失败步骤。调整该步骤时限为 60 分钟，并将诊断 job 总时限设为 90 分钟，保留全部 20 次检查后重新运行。


## fea4736 候选复测与堆诊断状态

Candidate `46712672626/a1`、Design `46712672749/a1` 与冻结 C0 `46712672568/a1` 对 source `fea47367b1f36ca1b315d2b51e5cf292258319d8` 均为官方 success。D409 Android 四种 360/412 与系统导航配置各通过 8/8。D409 Windows UI 在 96 和 144 DPI 各通过 24/24，计时历史各通过 10/10。
D409 Android artifact `15526340484` 的官方 SHA-256 为 `8112d87cee00f7417457583d31225f5bd366ff9cddbd14e1354e3c64ea0a2668`，Windows artifact `15523109097` 的官方 SHA-256 为 `a4f90afdf735777a3b3d1a83964e204d72c6dd6b59fe40c365c0e26d258a29a3`。两份 ZIP 均通过官方摘要和 CRC 核验。

D403 Android 原件 `46693182364/a1` 的 artifact `15512809707`，官方 SHA-256 为 `694ccf62318b06e50455e6777d1ecb49457a68d67a8bd973e92c0cc161bcbfdd`，读回为 58 项中 56 项通过、2 项失败，分别是 `android-touch-subtask-order-immediate-close` 与 `android-native-flow-template-snapshot-progress-archive`。同一产品/测试源的重跑 artifact `15525295701` 来自 `46712672626/a1`，官方 SHA-256 为 `4df9fe71edf3c973b6875a717a7de899d3f48748f8a7a4f364d39cd564d57053`，ZIP CRC 全部通过，58/58 通过。

两个归档里的 HTML 均为 24,091,428 字节。原始 SHA-256 分别为 `716894b45e3f220e1ddb3738134f95819b0619e33d92fb5ae9aa9c755a84c902` 和 `10131310950dd4733bb4876f4d86dde7fb0f4474553cb15fb3a21afa89422345`。差异仅在嵌入的 source SHA、run ID 与构建时间。规范化这三个身份字段后逐字节相同，SHA-256 为 `843a956eaa67b1a074c966ca9377dcc5ef41c1964b1affb7c426fe401d5fb3d9`。两次运行之间 Android 产品和测试源文件未变。

失败轮次的子任务轨迹未记录可信手柄 `touchend`，关闭按钮的可信事件存在，`dropped` 为 0。重跑记录到可信手柄 `touchend` 与可信关闭点击，手柄释放时累计一个仓库批次，随后弹窗关闭，`dropped` 为 0。失败轮次未观察到 `work-restore-templates` 点击。重跑在完整生命周期轨迹中记录到一次可信恢复点击，模板/流程恢复、两步完成和 Activity 重建检查均通过。这是同一 HTML 行为的间歇性非复现证据，尚未定位根因，也不据此声明回归已修复。

Windows 异常诊断 `46712672652/a1` 已完成独立读回。普通 Debug CRT 固定检查为 20/20，五轮 Full PageHeap 均完成原始 101 项且退出码为 0，IFEO 精确恢复通过。`_CRTDBG_CHECK_ALWAYS_DF` 请求 20 次，实际执行 19 次，每次均在 180 秒子进程时限退出；同一冻结测试断言“styled order actions undo without changing task fields”19/19 失败，已记录的 CRT 检查点均为 valid。诊断步骤因此未成功，原堆损坏根因仍未定位，也未据此声明已修复。详情见 D409-14 的 fea4736 读回记录。
