# 学者引用证据整理工具

[English](README.md)

> **不想自己运行？可以直接用网页版：[meritpetition.com](https://www.meritpetition.com/?utm_source=github&utm_medium=readme)。** 粘贴你的 Google Scholar 主页链接，大约五分钟就能免费整理出同样的证据，不需要任何密钥，还会据此起草 EB-1A 或 NIW 申请信。
>
> 这个工具由 Merit 团队开发，网页版也是我们做的。想自己运行的学者，用这里的版本就好。

给它一个 Google Scholar 主页，它会整理出：

- **你的论文**：引用次数，以及在所属领域里的排名；
- **引用你的论文**：作者、期刊或会议、年份、作者所在国家和地区，以及**对方引用你时写的原句**（Semantic Scholar 收录了的话）；
- **引用地图**：哪些国家、地区和机构在引用你，可以直接打印或存成 PDF。

![世界地图，按引用爱因斯坦的论文数量着色，上方是总数](images/citation-map.png)

![引用爱因斯坦的论文列表，包括国家和引用原句](images/citations.png)

## 怎么运行

需要 [Node.js](https://nodejs.org/zh-cn/download) 24 或更新的版本，其他什么都不用装。

1. **下载**：点页面上方绿色的 **Code** 按钮，选 **Download ZIP**。解压后，在这个文件夹里打开终端。

2. **申请两个密钥**，都是免费的。

   | 密钥 | 用途 | 在哪里获取 |
   |---|---|---|
   | SerpApi，必需 | 读取 Google Scholar | [serpapi.com/manage-api-key](https://serpapi.com/manage-api-key) |
   | OpenAlex，必需 | 查找引用你的论文和作者所在国家 | [openalex.org/settings/api-key](https://openalex.org/settings/api-key) |
   | Semantic Scholar，可选 | 查找引用原句 | [需要申请](https://www.semanticscholar.org/product/api#api-key-form)；没有的话，会使用它的公开接口 |

3. **把密钥填进名为 `.env` 的文件。**

   Mac：

   ```sh
   cp env.example .env && open -e .env
   ```

   Windows：

   ```bat
   copy env.example .env
   notepad .env
   ```

4. **运行**，然后按提示粘贴你的 Google Scholar 主页链接：

   ```sh
   node collect.js
   ```

   也可以把链接直接写在后面，记得加引号：`node collect.js "https://scholar.google.com/citations?user=…"`

## 你会得到什么

结果在 `results` 文件夹里：

| 文件 | 内容 |
|---|---|
| `citation-map.html` | 引用地图，用浏览器打开，打印时可以存成 PDF |
| `tables.html` | 你的论文和引用它们的论文，方便阅读 |
| `publications.csv`、`citations.csv` | 同样的表格，用 Excel 打开 |

文件内容是英文的，方便放进申请材料。

## 需要多久

大部分时间花在等 Semantic Scholar 上：为了不被拒绝，工具每 30 秒才查询一次，查完引用最多的十篇论文大约要六分钟。它有时很忙，被拒绝的查询会自动重试，时间也会更长。

如果中途停了，再运行一次同样的命令就行。查到的内容都存在 `cache` 文件夹里，不会重复查询，也不会重复消耗搜索次数。

你的主页上每 100 篇论文会用掉一次 SerpApi 搜索，免费账户每个月有 250 次。

## 选项

| 选项 | |
|---|---|
| `--papers 20` | 查找引用最多的 20 篇论文被谁引用，默认 10 篇，最多 25 篇 |
| `--citations 5000` | 从 Semantic Scholar 总共读取最多 5000 条引用，默认 1000 条 |
| `--publications 100` | 只读取前 100 篇论文，只用一次 SerpApi 搜索 |
| `--pace 5` | 每 5 秒查询一次 Semantic Scholar，适合有密钥的情况 |
| `--refresh` | 全部重新查询，更新结果 |

## 使用前请了解

- **引用列表并不完整。** 每篇论文会列出 OpenAlex 收录的、自身被引最多的 50 篇引用论文，再加上 Semantic Scholar 里最新的引用，直到上面的上限。地图则统计了 OpenAlex 收录的全部引用。OpenAlex 和 Google Scholar 的统计方法不同，总数会不一样。
- **自引是按姓氏判断的**，同姓的其他作者也会被标出来，请自己核对。
- **论文按完整标题和你的姓氏匹配。** 没找到的会留空，不会猜。
- **Influential** 是 Semantic Scholar 的判断，表示对方的工作建立在你的论文之上。**Field-weighted impact** 来自 OpenAlex，1.0 是同领域、同年份、同类型论文的世界平均水平。
- **提交申请前，请核对每一条证据。** 这个工具不提供法律意见。
- **密钥只留在你的电脑上**，只会发给它所属的服务。工具不会向 Merit 发送任何内容。

## 开发者

`npm test` 运行测试，不需要联网，也不需要密钥。`npm install && npm run typecheck` 检查类型。

数据来自 [Google Scholar](https://scholar.google.com)（通过 [SerpApi](https://serpapi.com)）、[OpenAlex](https://openalex.org) 和 [Semantic Scholar](https://www.semanticscholar.org)，地图来自 [Natural Earth](https://www.naturalearthdata.com)，国界按美国的画法。使用这些数据时，请遵守各个服务自己的条款。

[MIT 许可证](LICENSE)。
