# D409-16 Windows 崩溃栈与异步详情命令

## 诊断证据

Actions run `46637962384`、attempt 1、source `f427092a1fede8d760f380e4c576ac8056a1f05b` 的原生 PageHeap 诊断归档为 `15485293670-d409-win32-exception-capture-46637962384-1.zip`。下载字节数和 GitHub SHA-256 `3e425fd97f16cbfd6a35b746bb02d264aebc04b5eca18b1f9d0de9b703ea00e0` 一致，ZIP CRC 全部通过。

五次固定拖动均以 `0xC0000005` 退出，异常是对无效地址的读访问。五次的异常指令地址相同，PDB 与诊断 EXE 完全匹配。符号栈从 `user32.dll` 和 `comctl32.dll` 进入 `control_proc`，调用方是 `selection_checks` 的详情关闭检查。五次的原始拖动断言均执行到 82 项，退出前未完成剩余断言。

## 根因与改动

先前的保护在 `DefSubclassProc` 返回后立即重放详情按钮命令，但此时按钮的鼠标消息处理仍在 `control_proc` 调用栈内。详情关闭会同步销毁按钮及其父窗口，因而仍可能在 USER32/Common Controls 清理当前鼠标消息期间破坏控件生命周期。

本轮把详情按钮命令投递为详情面板的私有窗口消息。按钮子类处理完整返回、消息循环再次分派后，详情面板才重放原命令。原始拖动测试源保持冻结。诊断副本、候选九套件和 ASan 固定重复均在 GitHub runner 临时目录中生成单独的 `drag-test.c`，仅在原始 Back/Close `BM_CLICK` 返回后分派这条私有消息，原断言保持不变。生成回执绑定冻结源、适配源 SHA、变体、source SHA、run ID 和 attempt。正式候选及 ASan 都只编译该回执绑定的副本，不改动工作树中的测试源码。

同一轮修正 Windows launcher 观察器，允许实际打包目录使用工作流精确保留的 `d4-ui-<runId>-retry` 名称，并继续核验包回执与归档身份。

## 验证状态

Node 语法检查、YAML 1.2 解析、适配器锚点检查、静态源码准入清单和 `git diff --check` 均通过。准入清单当前包含 115 个文件、56 个保护跨度、12 个保留契约和 192 个冻结基线测试文件。本机没有执行 Windows 产品构建或测试。修复结果、固定拖动和原有回归仍须由本分支 GitHub Actions 对提交 SHA 验证。

本候选不改变数据模式、生产数据、同步协议或签名身份。
