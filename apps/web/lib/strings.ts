/**
 * Visitor-facing text, one line per string: [English, 简体中文, 繁體中文, 日本語].
 * The tuple type makes a missing language a type error, so `npm run typecheck` catches it.
 */
export const STRINGS: Record<string, [en: string, zh: string, zh_tw: string, ja: string]> = {
  'demo.bar': ['Demo site: pictures are placeholder drawings, not real AI output. No payments. Everything you make here is erased regularly.', '演示站：图片是占位示意图，不是真实的 AI 出图。不能付款，在这里做的内容会定期清空。', '展示站：圖片是占位示意圖，不是真實的 AI 出圖。不能付款，在這裡做的內容會定期清空。', 'デモサイト：画像は仮のイラストで、実際の AI 生成画像ではありません。支払いはできず、作成した内容は定期的に消去されます。'],
  'demo.try': ['Try the demo', '一键试用', '一鍵試用', 'デモを試す'],
  'demo.login': ['One click gives you a throw-away demo account with credits. No email needed.', '点一下就有带积分的临时演示账号，不用填邮箱。', '點一下就有帶積分的臨時展示帳號，不用填電子郵件。', 'ワンクリックでクレジット付きの使い捨てデモアカウントを使えます。メールアドレスは不要です。'],
  'demo.pay': ['Buying credits is switched off on the demo site.', '演示站不能购买积分。', '展示站不能購買積分。', 'デモサイトではクレジットを購入できません。'],
  'demo.off': ['This is switched off on the demo site.', '演示站没有开放这项功能。', '展示站沒有開放這項功能。', 'この機能はデモサイトでは利用できません。'],

  'form.email': ['Email', '邮箱', '電子郵件', 'メールアドレス'],
  'form.password': ['Password', '密码', '密碼', 'パスワード'],
  'form.code': ['2FA code', '两步验证码', '兩步驟驗證碼', '二段階認証コード'],

  'st.body': ['Body', '体型', '體型', '体型'], 'st.skin': ['Skin', '肤色', '膚色', '肌の色'], 'st.eyes': ['Eyes', '眼睛', '眼睛', '目'],
  'st.hair': ['Hair', '发型', '髮型', '髪型'], 'st.hair_color': ['Hair colour', '发色', '髮色', '髪の色'], 'st.makeup': ['Makeup', '妆容', '妝容', 'メイク'],
  'st.freckles': ['Freckles', '雀斑', '雀斑', 'そばかす'], 'st.tattoos': ['Tattoos', '纹身', '刺青', 'タトゥー'],
  'st.lighting': ['Lighting', '光线', '光線', 'ライティング'], 'st.lens': ['Lens', '镜头', '鏡頭', 'レンズ'],
  'st.count': ['Count', '张数', '張數', '枚数'], 'st.aspect': ['Aspect', '比例', '比例', '縦横比'], 'st.resolution': ['Resolution', '清晰度', '解析度', '解像度'],
  'st.standard': ['Standard 1024', '标准 1024', '標準 1024', '標準 1024'], 'st.hd': ['HD 1536', '高清 1536', '高畫質 1536', 'HD 1536'],
  'st.none': ['None', '不使用', '不使用', '使わない'],
  'st.locked': ['Identity and appearance are locked to this character. Outfit, pose and scene can still be changed.', '身份和外貌已锁定为这个角色，服饰、姿势和场景仍可以改。', '身分和外貌已鎖定為這個角色，服飾、姿勢和場景仍可以改。', '基本と外見はこのキャラクターに固定されています。衣装・ポーズ・シーンは変更できます。'],
  'st.upload': ['Upload', '上传', '上傳', 'アップロード'], 'st.custom_pose': ['custom skeleton', '自定义骨架', '自訂骨架', 'カスタム骨格'],
  'st.no_photos': ['Photos of real people are rejected automatically.', '真人照片会被自动拒绝。', '真人照片會被自動拒絕。', '実在の人物の写真は自動的に拒否されます。'],
  'st.balance': ['Balance', '余额', '餘額', '残高'], 'st.bonus': ['{n} bonus, SFW only', '其中 {n} 为赠送，仅限 SFW', '其中 {n} 為贈送，僅限 SFW', 'うちボーナス {n}（SFW のみ）'],
  'st.policy': ['Your extra details don’t meet our content policy.', '补充描述不符合内容政策。', '補充描述不符合內容政策。', '追加の説明がコンテンツポリシーに反しています。'],
  'st.no_provider': ['No generator is available for this combination right now.', '这个组合目前没有可用的生成服务。', '這個組合目前沒有可用的生成服務。', 'この組み合わせに対応する生成サービスは現在ありません。'],
  'st.withheld': ['Images withheld by safety review, not charged: {n}', '未通过安全审核的图片：{n} 张，不扣积分', '未通過安全審核的圖片：{n} 張，不扣積分', '安全審査で非表示になった画像：{n} 枚（消費なし）'],
  'st.missing': ['Images that could not be produced, not charged: {n}', '未能生成的图片：{n} 张，不扣积分', '未能生成的圖片：{n} 張，不扣積分', '生成できなかった画像：{n} 枚（消費なし）'],
  'st.charged': ['Credits charged: {n}', '已扣积分：{n}', '已扣積分：{n}', '消費クレジット：{n}'],
  'st.recent': ['Recent', '最近', '最近', '最近の生成'], 'st.all': ['All', '全部', '全部', 'すべて'], 'st.char_name': ['Character name', '角色名称', '角色名稱', 'キャラクター名'],

  'my.images': ['Images', '图片', '圖片', '画像'], 'my.history': ['History', '记录', '紀錄', '履歴'], 'my.empty': ['Nothing here yet.', '这里还没有内容。', '這裡還沒有內容。', 'まだ何もありません。'],
  'my.download': ['Download', '下载', '下載', 'ダウンロード'], 'my.variation': ['Variation', '再生成一张类似的', '再生成一張類似的', 'バリエーション'], 'my.delete': ['Delete', '删除', '刪除', '削除'],
  'my.delete_image': ['Delete this image?', '删除这张图片？', '刪除這張圖片？', 'この画像を削除しますか？'], 'my.delete_char': ['Delete this character?', '删除这个角色？', '刪除這個角色？', 'このキャラクターを削除しますか？'],
  'my.time': ['Time', '时间', '時間', '日時'], 'my.status': ['Status', '状态', '狀態', '状態'], 'my.rating': ['Rating', '分级', '分級', '区分'], 'my.use': ['Use in studio', '在创作台使用', '在創作台使用', 'スタジオで使う'],
  'job.queued': ['Waiting', '排队中', '排隊中', '待機中'], 'job.running': ['In progress', '生成中', '生成中', '生成中'], 'job.succeeded': ['Done', '完成', '完成', '完了'],
  'job.partial': ['Partly done', '部分完成', '部分完成', '一部完了'], 'job.failed': ['Failed', '失败', '失敗', '失敗'], 'job.blocked_input': ['Blocked', '已拦截', '已攔截', 'ブロック'],
  'job.blocked_output': ['Blocked', '已拦截', '已攔截', 'ブロック'], 'job.refunded': ['Refunded', '已退回', '已退回', '返却済み'],

  'ac.resend': ['Resend verification', '重新发送验证邮件', '重新寄送驗證郵件', '確認メールを再送'], 'ac.birth_year': ['Birth year', '出生年份', '出生年份', '生まれた年'],
  'ac.sfw_only': ['Adult content is not offered in your region.', '您所在地区不提供成人内容。', '您所在地區不提供成人內容。', 'お住まいの地域では成人向けコンテンツを提供していません。'],
  'ac.nsfw_with_av': ['Local law requires third-party age verification before any adult content.', '当地法律要求先完成第三方年龄验证。', '當地法律要求先完成第三方年齡驗證。', '現地の法律により、成人向けコンテンツには第三者による年齢確認が必要です。'],
  'ac.nsfw_self_declared': ['Suggestive content is available to adults; adult (NSFW) content requires age estimation.', '成人内容需先完成年龄估计。', '成人內容需先完成年齡估計。', '成人向けコンテンツの表示には年齢推定が必要です。'],
  'ac.av_note': ['Verification is done by a third-party provider. We only receive a pass/fail result, never your ID document, selfie or date of birth.', '验证由第三方服务完成。我们只收到通过或不通过，不会收到你的证件、自拍或出生日期。', '驗證由第三方服務完成。我們只收到通過或不通過，不會收到你的證件、自拍或出生日期。', '確認は第三者サービスが行います。当サイトが受け取るのは合否のみで、身分証・自撮り・生年月日は受け取りません。'],
  'ac.mosaic': ['Adult images are shown with mosaic in your region, as required by law.', '按当地法律要求，成人图片会打码显示。', '依當地法律要求，成人圖片會打碼顯示。', '法律により、お住まいの地域では成人向け画像にモザイクがかかります。'],
  'ac.enabled': ['Enabled', '已启用', '已啟用', '有効'], 'ac.enable': ['Enable', '启用', '啟用', '有効にする'], 'ac.setup': ['Set up', '设置', '設定', '設定する'],
  'ac.delete_prompt': ['Type DELETE to permanently delete your account', '输入 DELETE 以永久删除账号', '輸入 DELETE 以永久刪除帳號', 'アカウントを完全に削除するには DELETE と入力してください'],

  'su.title': ['Contact support', '联系客服', '聯絡客服', 'サポートに問い合わせる'], 'su.category': ['Category', '类别', '類別', 'カテゴリ'], 'su.subject': ['Subject', '主题', '主旨', '件名'],
  'su.message': ['Message', '内容', '內容', '内容'], 'su.send': ['Send', '发送', '傳送', '送信'], 'su.mine': ['My tickets', '我的工单', '我的工單', '問い合わせ履歴'], 'su.reply': ['Reply', '回复', '回覆', '返信'],
  'su.staff': ['Support', '客服', '客服', 'サポート'], 'su.you': ['You', '你', '你', 'あなた'],
  'su.general': ['General', '一般问题', '一般問題', '一般'], 'su.payment': ['Payment', '付款', '付款', '支払い'], 'su.credits': ['Credits', '积分', '積分', 'クレジット'], 'su.account': ['Account', '账号', '帳號', 'アカウント'],
  'su.age_verification': ['Age verification', '年龄验证', '年齡驗證', '年齢確認'], 'su.content': ['Content', '内容', '內容', 'コンテンツ'], 'su.privacy': ['Privacy', '隐私', '隱私', 'プライバシー'], 'su.likeness': ['Likeness', '肖像权', '肖像權', '肖像'],
  'su.open': ['Open', '处理中', '處理中', '対応中'], 'su.pending_user': ['Waiting for you', '等你回复', '等你回覆', '返信待ち'], 'su.pending_internal': ['Open', '处理中', '處理中', '対応中'], 'su.resolved': ['Resolved', '已解决', '已解決', '解決済み'], 'su.closed': ['Closed', '已关闭', '已關閉', '終了'],

  'rc.ethnicity': ['Appearance', '族裔外观', '族裔外觀', '外見'], 'rc.age': ['Age', '年龄', '年齡', '年齢'], 'rc.body': ['Body', '体型', '體型', '体型'], 'rc.hair': ['Hair', '发型', '髮型', '髪'],
  'rc.outfit': ['Outfit', '服饰', '服飾', '衣装'], 'rc.pose': ['Pose', '姿势', '姿勢', 'ポーズ'], 'rc.scene': ['Scene', '场景', '場景', 'シーン'], 'rc.style': ['Style', '风格', '風格', 'スタイル'], 'rc.rating': ['Rating', '分级', '分級', '区分'],
  'rc.copy': ['Copy JSON', '复制 JSON', '複製 JSON', 'JSON をコピー'],
};
