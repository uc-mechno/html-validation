# AGENTS.md

指定した URL リストに対して HTML バリデーションを行うコマンドラインツールです。

## コマンド

```bash
node html-validate-urls.js                          # バリデーション実行
DELAY_MS=3000 node html-validate-urls.js            # リクエスト間隔を 3 秒に延ばして実行
BASIC_AUTH_USER=user BASIC_AUTH_PASS=pass node html-validate-urls.js  # Basic 認証あり
```

テストランナー・ESLint・Prettier は設定されていません。

## モジュールシステム

`package.json` に `"type": "commonjs"` が設定されています。`import`/`export` ではなく `require`/`module.exports` を使用してください。

## ファイル構成

```
html-validate-urls.js  # メインスクリプト
urls.json              # バリデーション対象 URL リスト（文字列配列）
csv/                   # バリデーション結果の CSV 出力先
bu/                    # バックアップファイル置き場
```

## 実装原則

- **外部依存は `html-validate` のみ**。不要なパッケージを追加しない
- **URL リストの変更は `urls.json` のみ**編集する。JSON にコメント（`//`）は書けないため記載しない
- **バリデーションルールの変更**は `html-validate-urls.js` 内の `HtmlValidate` コンストラクタ設定で行う
- **リクエストは必ず逐次処理**。`Promise.all` などで並列化しない（DDoS 対策）

## CSV 出力

- 出力先：`csv/YYYYMMDDHHMMホスト名.csv`（ホスト名は `urls.json` の先頭 URL から自動取得）
- 列構成：`url` / `status` / `line` / `column` / `severity` / `message`
- Excel での文字化け防止のため UTF-8 BOM 付きで書き出す

## バックアップ

バックアップを作成する場合は以下の形式で `bu/` ディレクトリへ格納する。

```
bu/[YYYYMMDDHHMM][ファイル名].[拡張子].bak
例: bu/202604231328html-validate-urls.js.bak
```

## ドキュメント更新ルール

`html-validate-urls.js` に仕様変更を加えた場合、**必ず同じタイミングで** 以下も更新する。

| 対象ファイル | 更新が必要な箇所の例 |
|---|---|
| `README.md` | 関数説明・CSV ファイル名形式・環境変数・出力例など |
| `.github/copilot-instructions.md` | 関数シグネチャ・ファイル名形式・実装原則など |

更新の判断基準：
- 関数のシグネチャ（引数・戻り値）が変わった
- CSV のファイル名形式・列構成が変わった
- 環境変数の追加・削除・既定値変更があった
- 処理フロー（逐次/並列・ディレイ・リトライ等）が変わった
- ディレクトリ構成が変わった

## ブランチ管理（GitHub Flow）

- **運用モデル**: GitHub Flow
- `main` ブランチは常にデプロイ可能な状態を維持する
- 作業は `main` からブランチを切って行い、プルリクエスト経由でマージする
- ブランチ名: スラッシュ区切りの小文字ケバブケース（例: `feature/add-retry`、`fix/csv-encoding`）
- `main` への直接プッシュは禁止
