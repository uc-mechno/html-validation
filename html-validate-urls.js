'use strict';

/**
 * html-validate-urls.js
 *
 * urls.json に記載した URL を順番に取得し、HTML バリデーションを行うスクリプト。
 *
 * DDoS 対策:
 *  - リクエストは逐次処理（並列なし）
 *  - リクエスト間に固定ディレイ + ランダムジッターを挿入
 *  - タイムアウトを設定し長時間の接続を遮断
 *  - 429 Too Many Requests の場合はバックオフして自動リトライ
 *  - リダイレクト上限あり（無限ループ防止）
 *  - User-Agent を明示的に指定
 *
 * 使い方:
 *  node html-validate-urls.js
 *
 * 環境変数による設定:
 *  DELAY_MS         : リクエスト間の基本ウェイト時間（ms）。デフォルト 1000
 *  JITTER_MS        : ランダムジッター上限（ms）。デフォルト 500
 *  TIMEOUT_MS       : 1リクエストのタイムアウト（ms）。デフォルト 10000
 *  MAX_RETRIES      : 429 時の最大リトライ回数。デフォルト 3
 *  RETRY_WAIT_MS    : 429 時の基本待機時間（ms）。デフォルト 5000
 *  BASIC_AUTH_USER  : Basic 認証のユーザー名（未設定時は認証なし）
 *  BASIC_AUTH_PASS  : Basic 認証のパスワード（未設定時は認証なし）
 */

const http  = require('http');
const https = require('https');
const path  = require('path');
const fs    = require('fs');
const { HtmlValidate } = require('html-validate');

// ── 設定 ────────────────────────────────────────────────────────────────────
/** 環境変数を整数として読み取る。不正値・未設定時は defaultVal を返す */
function parseIntEnv(val, defaultVal) {
  const n = parseInt(val ?? '', 10);
  return isNaN(n) ? defaultVal : n;
}

const DELAY_MS        = parseIntEnv(process.env.DELAY_MS,      1000);
const JITTER_MS       = parseIntEnv(process.env.JITTER_MS,     500);
const TIMEOUT_MS      = parseIntEnv(process.env.TIMEOUT_MS,    10000);
const MAX_RETRIES     = parseIntEnv(process.env.MAX_RETRIES,   3);
const RETRY_WAIT_MS   = parseIntEnv(process.env.RETRY_WAIT_MS, 5000);
const BASIC_AUTH_USER = process.env.BASIC_AUTH_USER ?? '';
const BASIC_AUTH_PASS = process.env.BASIC_AUTH_PASS ?? '';

const USER_AGENT    = 'html-validate-bot/1.0 (private tool; not-for-production)';
const MAX_REDIRECTS = 5;

/** Basic 認証ヘッダー値（設定されている場合のみ） */
const BASIC_AUTH_HEADER = (BASIC_AUTH_USER && BASIC_AUTH_PASS)
  ? 'Basic ' + Buffer.from(`${BASIC_AUTH_USER}:${BASIC_AUTH_PASS}`).toString('base64')
  : null;

// ── html-validate ルール設定 ─────────────────────────────────────────────────
// html-validate:recommended をベースとする。
// コメントアウト行 → recommended と同じ値（参照用）
// 有効行         → recommended から意図的に上書きしている設定
const validate = new HtmlValidate({
  extends: ['html-validate:recommended'],
  rules: {
    // ---- HTML 構文・基本概念 ------------------------------------------------
    // 'attr-delimiter':              'error', // 属性キーと値の間のスペース禁止
    // 'attr-spacing':                'error', // 属性間のスペースを必須化
    // 'close-attr':                  'error', // 終了タグへの属性禁止
    // 'close-order':                 'error', // 要素の正しい閉じ順を必須化
    // 'element-name':                'error', // 不正な要素名の禁止
    // 'form-dup-name':               'error', // フォームコントロールの name 重複禁止
    // 'map-dup-name':                'error', // <map name> の重複禁止
    // 'map-id-name':                 'error', // <map> の name と id の一致を必須化
    // 'no-dup-attr':                 'error', // 属性の重複禁止（role 重複など）
    // 'no-dup-class':                'error', // クラスの重複禁止
    // 'no-raw-characters':           'error', // エスケープされていない特殊文字の禁止
    // 'no-redundant-for':            'error', // 冗長な label の for 属性の禁止
    'script-type':                 'off',   // <script type="text/javascript"> の旧記法（レガシー記法が多いため無効）
    // 'unrecognized-char-ref':       'error', // 未認識の文字参照の禁止
    // 'valid-autocomplete':          'error', // autocomplete 属性の値の妥当性検証
    // 'valid-id':                    'error', // id が有効な識別子であることを必須化

    // ---- コンテンツモデル --------------------------------------------------
    // 'attribute-allowed-values':    'error', // 許可された属性値の検証
    // 'attribute-misuse':            'error', // 属性の不正な使用コンテキスト
    // 'element-permitted-content':   'error', // 許可されたコンテンツの検証
    // 'element-permitted-occurrences':'error', // 許可された要素出現回数の検証
    // 'element-permitted-order':     'error', // 必須の要素順序の検証
    // 'element-permitted-parent':    'error', // 許可された親要素の検証
    // 'element-required-ancestor':   'error', // 必須の祖先要素の検証
    // 'element-required-attributes': 'error', // 必須属性の存在を確認
    // 'element-required-content':    'error', // 必須の子要素の存在を確認
    // 'input-attributes':            'error', // input 属性の使用法を検証
    // 'no-multiple-main':            'error', // <main> 要素の複数使用禁止
    // 'script-element':              'error', // <script> の終了タグを必須化
    // 'void-content':                'error', // void 要素へのコンテンツ禁止

    // ---- 非推奨・廃止 ------------------------------------------------------
    // 'deprecated':                  'off', // 非推奨・廃止要素の使用禁止
    // 'deprecated-class':            'off', // 非推奨 CSS クラスの使用禁止
    // 'deprecated-rule':             'off', // 非推奨ルールの使用禁止
    // 'no-conditional-comment':      'off', // IE 条件コメントの禁止
    // 'no-deprecated-attr':          'off', // 非推奨属性（align, border 等）の禁止

    // ---- アクセシビリティ ---------------------------------------------------
    // 'area-alt':                    'error', // <area> 要素への代替テキスト必須
    // 'aria-hidden-body':            'error', // <body> への aria-hidden 付与禁止
    // 'aria-label-misuse':           'error', // aria-label が使えない要素への付与禁止
    // 'empty-heading':               'error', // 空の見出し要素の禁止
    // 'empty-title':                 'error', // 空の <title> 要素の禁止
    // 'hidden-focusable':            'error', // フォーカス可能要素への aria-hidden 禁止
    // 'input-missing-label':         'error', // <input> に対応する <label> の欠如
    // 'meta-refresh':                'error', // meta refresh に 0 秒以外の遅延禁止
    // 'multiple-labeled-controls':   'error', // 1つの <label> が複数コントロールを参照
    // 'no-abstract-role':            'error', // ARIA 抽象ロールの直接使用禁止
    // 'no-autoplay':                 'error', // メディア要素の autoplay 属性禁止
    // 'no-implicit-button-type':     'error', // <button> の暗黙的な type 禁止
    // 'no-redundant-aria-label':     'error', // aria-label と label で同じテキストの重複禁止
    // 'no-redundant-role':           'error', // 要素の暗黙ロールと同じ role 属性禁止
    // 'prefer-native-element':       'error', // ARIA ロールよりネイティブ要素を推奨
    // 'svg-focusable':               'error', // <svg> への focusable 属性を必須化
    // 'tel-non-breaking':            'error', // 電話番号での非改行文字を必須化
    // 'text-content':                'error', // 要素への有効なテキストコンテンツを必須化
    // 'unique-landmark':             'error', // ランドマークの一意な名前を必須化
    // 'wcag/h30':                    'error', // WCAG H30: リンクテキストの提供
    // 'wcag/h32':                    'error', // WCAG H32: 送信ボタンの提供
    // 'wcag/h36':                    'error', // WCAG H36: 送信ボタン画像の alt テキスト
    // 'wcag/h37':                    'error', // WCAG H37: img 要素の alt 属性
    // 'wcag/h63':                    'error', // WCAG H63: scope 属性でヘッダーとデータセルを関連付け
    // 'wcag/h67':                    'error', // WCAG H67: 装飾画像の null alt テキスト
    // 'wcag/h71':                    'error', // WCAG H71: フォームコントロールグループの説明

    // ---- セキュリティ -------------------------------------------------------
    // 'autocomplete-password':       'off', // パスワード入力への autocomplete 属性必須
    // 'require-csp-nonce':           'off', // リソースへの CSP nonce 必須
    // 'require-sri':                 'off', // 外部リソースへの SRI（integrity）属性必須

    // ---- SEO ----------------------------------------------------------------
    // 'long-title':                  'off', // <title> が長すぎる

    // ---- スタイル・記法 -----------------------------------------------------
    // 'attr-case':                   'off', // 属性名の大文字小文字スタイル
    // 'attr-pattern':                'off', // 属性名のパターン制約
    'attr-quotes':                 'off', // 属性値のクォートスタイル
    // 'attribute-boolean-style':     'off', // boolean 属性の記法スタイル
    // 'attribute-empty-style':       'off', // 空属性の記法スタイル
    // 'class-pattern':               'off', // クラス名のパターン制約
    'doctype-style':               'off', // DOCTYPE の大文字小文字スタイル
    // 'element-case':                'off', // 要素名の大文字小文字スタイル
    // 'id-pattern':                  'off', // id のパターン制約
    // 'name-pattern':                'off', // フォームコントロールの name パターン制約
    // 'no-implicit-close':           'off', // 省略可能な終了タグの明示的な記述
    // 'no-implicit-input-type':      'off', // <input> の暗黙的な type 禁止
    'no-inline-style':             'off', // インラインスタイル（style="..."）の禁止（CMS生成のため無効）
    // 'no-self-closing':             'off', // void 以外の要素の自己終了タグ禁止
    // 'no-style-tag':                'off', // <style> タグの使用禁止
    'no-trailing-whitespace':      'off', // 行末スペース禁止
    // 'prefer-button':               'off', // ボタン用 <input> より <button> を推奨
    // 'prefer-tbody':                'off', // <tr> を <tbody> で囲むことを推奨
    'void-style':                  'off', // void 要素の閉じ方（<br> vs <br/>）

    // ---- ドキュメント -------------------------------------------------------
    // 'allowed-links':               'error', // 禁止するリンク種別
    // 'doctype-html':                'off', // "html" DOCTYPE の使用を必須化
    // 'heading-level':               'error', // 見出しレベルのスキップ禁止（h1 から順番に）
    // 'missing-doctype':             'off', // DOCTYPE の欠如禁止
    // 'no-dup-id':                   'error', // id の重複禁止
    // 'no-missing-references':       'error', // 存在しない要素参照の禁止
    // 'no-utf8-bom':                 'off', // UTF-8 BOM の禁止
    // 'valid-for':                   'off', // <label for> がラベル付け可能な要素を参照

    // ---- その他 -------------------------------------------------------------
    // 'no-unknown-elements':         'off', // 未知の要素の使用禁止
    // 'no-unused-disable':           'off', // 未使用の disable ディレクティブの禁止
  },
});

/** エラーを無視するセレクタのリスト（必要に応じて追記） */
const ignoreSelectors = [
  // '.some-plugin .has-error',
];

// ── ユーティリティ ──────────────────────────────────────────────────────────

/** ms 待機する */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** ランダムジッター付きのウェイト */
function waitWithJitter() {
  const jitter = Math.floor(Math.random() * JITTER_MS);
  return sleep(DELAY_MS + jitter);
}

/**
 * HTTP/HTTPS で URL の HTML を取得する。
 * リダイレクト追跡・タイムアウト・ステータスコード確認を行う。
 * @param {string} url
 * @param {number} redirectCount
 * @returns {Promise<{ statusCode: number, body: string }>}
 */
function fetchHTML(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > MAX_REDIRECTS) {
      return reject(new Error(`リダイレクト上限（${MAX_REDIRECTS}回）を超えました: ${url}`));
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      return reject(new Error(`不正な URL です: ${url}`));
    }

    const lib = parsedUrl.protocol === 'https:' ? https : http;

    const reqHeaders = {
      'User-Agent': USER_AGENT,
      'Accept':     'text/html,application/xhtml+xml',
    };
    if (BASIC_AUTH_HEADER) {
      reqHeaders['Authorization'] = BASIC_AUTH_HEADER;
    }

    const options = {
      hostname: parsedUrl.hostname,
      port:     parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path:     parsedUrl.pathname + parsedUrl.search,
      method:   'GET',
      headers:  reqHeaders,
      timeout:  TIMEOUT_MS,
    };

    const req = lib.request(options, (res) => {
      // リダイレクト処理
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        const redirectUrl = new URL(res.headers.location, url).toString();
        res.resume(); // 本文を破棄
        return resolve(fetchHTML(redirectUrl, redirectCount + 1));
      }

      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ statusCode: res.statusCode, body: data }));
    });

    req.on('timeout', () => {
      req.destroy(new Error(`タイムアウト（${TIMEOUT_MS}ms）: ${url}`));
    });

    req.on('error', err => reject(err));
    req.end();
  });
}

/**
 * 1 URL に対してバリデーションを実行し、結果行の配列を返す。
 * 429 の場合はバックオフしてリトライする。
 * @param {string} url
 * @returns {Promise<Array<{url:string, status:string, line:string|number, column:string|number, severity:string, message:string}>>}
 */
async function validateUrl(url) {
  let attempt = 0;

  while (true) {
    attempt++;
    let result;
    try {
      result = await fetchHTML(url);
    } catch (err) {
      console.error(`[ERROR] 取得失敗 ${url}: ${err.message}`);
      return [{ url, status: 'FETCH_ERROR', line: '', column: '', severity: 'ERROR', message: err.message }];
    }

    // 429 Too Many Requests → バックオフしてリトライ
    if (result.statusCode === 429) {
      if (attempt > MAX_RETRIES) {
        console.error(`[ERROR] 429 が続いたため ${url} をスキップします（${MAX_RETRIES}回リトライ済み）`);
        return [{ url, status: 'SKIP', line: '', column: '', severity: 'ERROR', message: '429 Too Many Requests: リトライ上限超過' }];
      }
      const waitMs = RETRY_WAIT_MS * attempt;
      console.warn(`[WARN]  429 Too Many Requests: ${url} → ${waitMs}ms 待機後リトライ (${attempt}/${MAX_RETRIES})`);
      await sleep(waitMs);
      continue;
    }

    if (result.statusCode !== 200) {
      console.error(`[ERROR] HTTP ${result.statusCode}: ${url}`);
      return [{ url, status: `HTTP_${result.statusCode}`, line: '', column: '', severity: 'ERROR', message: `HTTP ${result.statusCode}` }];
    }

    // バリデーション実行
    const report = await validate.validateString(result.body);
    const rows = [];

    if (!report.valid) {
      for (const fileResult of report.results) {
        const errors = fileResult.messages.filter(
          msg => !ignoreSelectors.includes(msg.selector)
        );
        for (const msg of errors) {
          // 最初のエラー時のみ [NG] ヘッダーを表示（重複防止）
          if (rows.length === 0) console.log(`\n[NG] ${url}`);
          const level = msg.severity === 2 ? 'ERROR' : 'WARN';
          console.log(`  [${level}] 行 ${msg.line} 列 ${msg.column}: ${msg.message}`);
          rows.push({ url, status: 'NG', line: msg.line, column: msg.column, severity: level, message: msg.message });
        }
      }
      // ignoreSelectors で全エラーが除外された場合は OK 扱い
      if (rows.length === 0) {
        console.log(`[OK] ${url}`);
        rows.push({ url, status: 'OK', line: '', column: '', severity: '', message: '' });
      }
    } else {
      console.log(`[OK] ${url}`);
      rows.push({ url, status: 'OK', line: '', column: '', severity: '', message: '' });
    }
    return rows;
  }
}

// ── CSV 出力 ────────────────────────────────────────────────────────────────

/** CSV フィールドをエスケープする */
function csvEscape(val) {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

/**
 * バリデーション結果を csv/ ディレクトリに保存する。
 * ファイル名: YYYYMMDDHHMMサイトのURL.csv
 */
function writeCsv(rows, urls) {
  const csvDir = path.join(__dirname, 'csv');
  fs.mkdirSync(csvDir, { recursive: true });

  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}`;
  const siteLabel = urls && urls.length > 0
    ? new URL(urls[0]).hostname
    : 'unknown';
  const outputPath = path.join(csvDir, `${timestamp}${siteLabel}.csv`);

  const header = ['url', 'status', 'line', 'column', 'severity', 'message'];
  const lines = [header.join(',')];
  for (const row of rows) {
    lines.push(header.map(k => csvEscape(row[k])).join(','));
  }

  // Excel で文字化けしないよう UTF-8 BOM を先頭に付与
  fs.writeFileSync(outputPath, '\uFEFF' + lines.join('\n'), 'utf8');
  console.log(`\nCSV 保存: ${outputPath}`);
}

// ── メイン処理 ──────────────────────────────────────────────────────────────
async function main() {
  const urlsFile = path.join(__dirname, 'urls.json');
  let urls;
  try {
    urls = JSON.parse(fs.readFileSync(urlsFile, 'utf8'));
  } catch (err) {
    console.error(`urls.json の読み込みに失敗しました: ${err.message}`);
    process.exit(1);
  }

  if (!Array.isArray(urls) || urls.length === 0) {
    console.error('urls.json が空か配列ではありません。');
    process.exit(1);
  }

  console.log(`HTML バリデーション開始: ${urls.length} 件`);
  console.log(`設定 → ディレイ: ${DELAY_MS}ms, ジッター: ~${JITTER_MS}ms, タイムアウト: ${TIMEOUT_MS}ms\n`);

  const allRows = [];

  let okCount = 0, ngCount = 0, errCount = 0;

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if (i > 0) {
      // 2件目以降はリクエスト前にウェイトを挟む
      await waitWithJitter();
    }
    const rows = await validateUrl(url);
    if (rows) {
      allRows.push(...rows);
      const s = rows[0].status;
      if (s === 'OK') okCount++;
      else if (s === 'NG') ngCount++;
      else errCount++;
    }
  }

  writeCsv(allRows, urls);
  console.log('\n── 結果サマリー ──────────────────────────────────────────────────────────');
  console.log(`  OK: ${okCount} 件 / NG: ${ngCount} 件 / エラー: ${errCount} 件`);
  console.log('\n完了');
}

main().catch(err => {
  console.error('予期しないエラーが発生しました:', err);
  process.exit(1);
});
