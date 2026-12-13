# TokenWorks 0.3 本地分支

保留上游 baiyuscc13724-max/dsh-progress-reporter 的署名和 MIT 许可。
`local/tokenworks-progress-v0.3.0` 从 `v0.2.2-local.1`（ef7ec8b）分出。
本地候选仅面向词元工坊 0.3.1。DSH 版本号相同不能证明其他发行版可用。

宿主提供所有 peer。锁文件用 `npm install --package-lock-only --legacy-peer-deps --offline --ignore-scripts --no-audit` 更新，移除陈旧的 0.1.x 依赖树。安装由宿主校验。
复核见 [迁移审核](docs/tokenworks-0.3-migration.md)，旧说明可从原标签读取。
