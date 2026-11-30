/**
 * Error codes of the API. An error answer (status 400 and above) keeps its Russian text in `error` (the source
 * language, shown as is by older panels and the bot) and gets a stable `code`, plus `params` for the values a text
 * template holds ("{sec}"). The panel translates by the code (core-frontend/src/locales/errors.en.ts) and falls back
 * to the text. The handlers keep writing plain texts: `errorCodes` finds the code by the text, and
 * test/errors.test.ts fails when a text in the code is missing here or an entry here is no longer used.
 */
import type { RequestHandler } from 'express';

export const ERRORS = {
  // ---- request, access, limits ----
  bad_json: 'Некорректный JSON в запросе',
  too_large: 'Слишком большой запрос',
  bad_request: 'Некорректный запрос',
  internal_error: 'Внутренняя ошибка сервера',
  auth_required: 'Требуется вход',
  admin_only: 'Это действие доступно только администратору',
  staff_only: 'Это действие доступно администратору и модератору',
  perm_missing: 'У вас нет права на это действие: его выдаёт администратор',
  csrf_header_missing: 'Запрос отклонён: не хватает заголовка X-CoreGSM',
  rate_limited: 'Слишком много запросов. Подождите минуту.',
  rate_limited_later: 'Слишком много запросов. Попробуйте позже.',
  too_many_connections: 'Слишком много открытых подключений',
  history_entry_not_found: 'Запись не найдена',
  history_not_revertible: 'Эту настройку вернуть нельзя',
  no_active_ban: 'Для этого ника нет действующего бана',
  game_account_unknown: 'Игровой аккаунт игрока панели неизвестен: выдайте бан в игре командой .ban',
  appeal_exists: 'Заявка на этот ник уже отправлена и ждёт ответа',
  appeal_not_found: 'Заявка на разбан не найдена',
  appeal_message_bad: 'Напишите сообщение (до 1000 знаков)',
  appeal_decided: 'По этой заявке решение уже принято',
  appeal_thread_full: 'В переписке слишком много сообщений',
  incident_not_found: 'Сбой не найден: возможно, история опросов за это время уже удалена',
  disk_clean_failed: 'Не удалось освободить место: {reason}',
  game_preview_bad: 'Выберите сервер, ник и введите текст',
  game_no_token: 'Для сервера не создан токен плагина',
  slug_format: 'Короткое имя: латиница, цифры и дефисы, от 2 до 40 знаков',
  slug_number: 'Короткое имя не может состоять только из цифр',
  slug_taken: 'Это короткое имя уже занято другим сервером',
  too_many_attempts: 'Слишком много попыток. Подождите 10 минут.',
  bad_data: 'Неверные данные',
  bad_data_lower: 'неверные данные',
  check_form: 'Проверьте поля формы',
  check_fields: 'Проверьте поля',
  not_found: 'Не найдено',
  api_key_limit: 'Можно держать не больше {n} действующих ключей: отзовите ненужные',

  // ---- sign-in, setup, registration ----
  login_locked: 'Слишком много неверных попыток. Повторите через {sec} с.',
  announcement_no_text: 'Введите текст объявления',
  announcement_long: 'Текст не длиннее {n} символов',
  announcement_no_channel: 'Выберите канал Discord',
  announcement_bad_time: 'Укажите время в будущем, не дальше года',
  announcement_limit: 'Не больше {n} запланированных объявлений',
  game_chat_channel: 'Не удалось определить канал webhook: сохраните адрес заново',
  game_link_missing: 'Привязка не найдена',
  game_schedule_limit: 'Не больше 20 расписаний',
  game_schedule_missing: 'Расписание не найдено',
  game_ban_missing: 'Бан не найден',
  game_restart_server: 'Выберите сервер с плагином',
  game_restart_short: 'Минимум 10 секунд',
  game_restart_long: 'Не больше 6 часов',
  game_restart_format: 'Время не распознано: введите, например, 5m, 30s или 1h',
  game_news_pick: 'Выберите сервер и введите текст',
  game_news_too_fast: 'Слишком часто: подождите пару секунд',
  game_news_empty: 'Введите текст',
  game_news_raw_long: 'Слишком длинный текст (больше {n} знаков с тегами)',
  game_news_long: 'Слишком длинное сообщение: {n} из {max} знаков',
  game_news_rule_name: 'Введите название',
  game_news_period: 'Конец периода раньше начала',
  game_news_interval: 'Интервал: от {n} минут до недели',
  game_news_times: 'Укажите хотя бы одно время (ЧЧ:ММ)',
  game_news_future: 'Время отправки должно быть в будущем',
  game_news_rules_limit: 'Не больше {n} автообъявлений',
  game_news_rule_missing: 'Автообъявление не найдено',
  game_news_bytes: 'Слишком длинное сообщение для игры: {n} из {max} байт (русские буквы занимают по 2 байта)',
  game_news_color: 'Цвет задаётся как #RRGGBB',
  game_news_webhook: 'Это не адрес webhook Discord (https://discord.com/api/webhooks/…)',
  game_news_webhook_missing: 'Сначала укажите webhook',
  game_news_templates_limit: 'Не больше {n} шаблонов',
  captcha_required: 'Подтвердите, что вы не робот: страница решит небольшую задачу сама',
  ip_locked: 'Слишком много неудачных попыток входа с этого адреса. Повторите через {sec} с.',
  bad_credentials: 'Неверный логин или пароль',
  registration_pending: 'Заявка на регистрацию ещё не одобрена администратором',
  already_set_up: 'Панель уже настроена. Войдите под своим логином.',
  bad_setup_code: 'Неверный код установки',
  not_set_up: 'Панель ещё не настроена: сначала создайте администратора',
  registration_closed: 'Регистрация закрыта администратором',
  rules_required: 'Нужно согласиться с правилами сообщества',
  login_taken: 'Этот логин уже занят',
  too_many_registrations: 'Слишком много регистраций с этого адреса. Попробуйте позже.',
  username_format: 'Логин: 3-32 символа: буквы, цифры, пробел между словами, _ . -',
  password_min_10: 'Пароль должен быть не короче 10 символов',
  password_min_8: 'Пароль должен быть не короче 8 символов',

  // ---- the signed-in user ----
  new_password_min_8: 'Новый пароль должен быть не короче 8 символов',
  passwords_differ: 'Пароли не совпадают',
  wrong_current_password: 'Текущий пароль неверен',
  two_factor_code_bad: 'Неверный код подтверждения',
  too_many_attempts_later: 'Слишком много попыток. Попробуйте позже.',
  two_factor_already_on: 'Двухфакторная защита уже включена',
  two_factor_code_required: 'Введите код из приложения',
  two_factor_not_started: 'Сначала начните настройку',
  two_factor_enable_code_bad: 'Код не подошёл. Проверьте время на телефоне и попробуйте ещё раз',
  two_factor_not_on: 'Двухфакторная защита не включена',
  password_wrong: 'Пароль неверен',
  two_factor_code_mismatch: 'Код не подошёл',
  email_needs_password: 'Введите текущий пароль, чтобы изменить почту',
  check_address: 'Проверьте адрес',
  bad_email: 'Некорректный адрес электронной почты',
  email_taken: 'Этот адрес уже привязан к другому аккаунту',
  session_not_found: 'Сеанс не найден',
  set_password_first: 'Сначала задайте пароль в профиле: иначе войти будет нечем',
  unknown_timezone: 'Неизвестный часовой пояс',
  check_settings: 'Проверьте настройки',
  profile_text_limits: 'Ник — до 40 символов, о себе — до 200',
  unknown_banner: 'Неизвестный фон',
  profile_not_found: 'Профиль не найден или скрыт',
  image_unreadable: 'Не удалось прочитать картинку: выберите PNG, JPG или WebP',
  image_3mb: 'Нужна картинка PNG, JPG или WebP до 3 МБ',
  image_4mb: 'Нужна картинка PNG, JPG или WebP до 4 МБ',
  image_5mb: 'Нужна картинка PNG, JPG или WebP до 5 МБ',
  unknown_notification_type: 'Неизвестный тип уведомления',
  ids_or_all: 'Укажите ids или all',

  // ---- e-mail and password reset ----
  enter_login_or_email: 'Введите логин или адрес почты',
  mail_not_configured: 'Отправка почты не настроена администратором',
  mail_wait: 'Письмо уже отправлено. Подождите минуту перед повторной отправкой.',
  smtp_first: 'Сначала укажите SMTP-сервер и сохраните настройки',
  email_first: 'Сначала укажите адрес электронной почты',
  link_invalid: 'Ссылка недействительна или устарела',
  reset_link_invalid: 'Ссылка недействительна или устарела. Запросите сброс ещё раз.',
  test_mail_address: 'Укажите адрес, на который отправить пробное письмо',
  too_many_resets: 'Слишком много запросов на сброс пароля. Попробуйте позже.',
  smtp_host_format: 'Адрес сервера: только имя хоста или IP',

  // ---- users (administrators) ----
  request_not_found: 'Заявка не найдена',
  bad_role: 'Неверная роль',
  user_not_found: 'Пользователь не найден',
  last_admin_demote: 'Нельзя снять права с последнего администратора',
  last_admin_delete: 'Нельзя удалить последнего администратора',
  delete_self: 'Нельзя удалить собственную учётную запись',
  account_banned: 'Учётная запись заблокирована администратором',
  ban_self: 'Нельзя заблокировать собственную учётную запись',
  ban_admin: 'Администратора нельзя заблокировать: сначала смените ему роль',
  ban_not_found: 'Блокировка не найдена',

  // ---- settings, branding, updates ----
  proxy_format: 'Прокси: host:port:логин:пароль, socks5://логин:пароль@host:port или http://host:port',
  bad_bot_token: 'Это не похоже на токен бота: он состоит из трёх частей через точки. Скопируйте его целиком в Discord Developer Portal (Bot → Reset Token).',
  branding_format: 'Название до 32 символов, цвет в виде #RRGGBB',
  players_shown_range: 'Число ников: от 0 до 20',
  poll_settings_range: 'Подтверждение недоступности: от 1 до 5 опросов, параллельность: от 1 до 32, правило «N из M»: числа от 1 до 20',
  ch_redirect: 'Получатель ответил перенаправлением ({status}): укажите конечный адрес',
  ch_http_error: 'Получатель ответил ошибкой {status}',
  ch_no_recipient_set: 'Не указан ни один получатель',
  ch_gone: 'Канал удалён или выключен',
  ch_name_required: 'Дайте каналу название',
  ch_name_long: 'Название не длиннее 60 символов',
  ch_bad_email: 'Неверный адрес почты: {list}',
  ch_recipient_required: 'Укажите хотя бы одного получателя',
  ch_recipients_many: 'Получателей не больше 20',
  ch_limit: 'Каналов не больше {n}',
  ch_not_found: 'Канал не найден',
  ch_kind_fixed: 'Тип канала изменить нельзя: создайте новый',
  url_required: 'Укажите адрес вебхука (не длиннее 500 символов)',
  url_invalid: 'Адрес вебхука указан неверно: нужен вид https://example.com/hook',
  url_scheme: 'Разрешены только адреса http:// и https://',
  url_credentials: 'Логин и пароль в адресе не поддерживаются: используйте секрет подписи',
  url_host_missing: 'В адресе нет имени сервера',
  url_private: 'Адрес из локальной сети или служебный: он запрещён. Разрешить такие адреса можно отдельной настройкой канала',
  url_local_name: 'Локальные имена запрещены. Разрешить такие адреса можно отдельной настройкой канала',
  update_not_configured: 'Обновление из панели не настроено на сервере. Выполните: sudo coregsm update',
  update_running: 'Обновление уже выполняется',
  update_request_failed: 'Не удалось создать запрос на обновление (нет прав на папку /app/update)',
  rollback_not_configured: 'Откат из панели не настроен на сервере. Выполните: sudo coregsm rollback',
  update_or_rollback_running: 'Сейчас выполняется обновление или откат',
  rollback_unavailable: 'Откат недоступен: предыдущая версия не сохранена',
  request_pending: 'Запрос уже ожидает выполнения',
  update_channel_locked: 'Канал задан переменными окружения сервера',
  update_channel_invalid: 'Канал: release или main',
  update_version_invalid: 'Некорректная версия',
  update_notify_channel_invalid: 'Некорректный канал',
  game_file_invalid: 'Файл игры не прошёл проверку',
  news_templates_invalid: 'Шаблоны: не больше 12, у каждого название и текст',
  discord_style_invalid: 'Стиль сообщений: цвет вида #5a4bd1, подпись до 40 символов',
  poll_invalid: 'Проверьте голосование: вопрос от 3 символов, от 2 до 10 разных вариантов, время окончания в будущем',
  poll_not_found: 'Голосование не найдено',
  poll_option_invalid: 'Такого варианта нет',
  poll_closed: 'Голосование завершено',
  welcome_invalid: 'Приветствие: проверьте канал и длину текста (до 1000 символов)',
  rollback_request_failed: 'Не удалось создать запрос на откат (нет прав на папку /app/update)',

  // ---- servers, Discord bindings, alerts, deliveries ----
  server_not_found: 'Сервер не найден',
  player_not_found: 'Игрок не найден',
  counter_exists: 'Этот канал уже стал счётчиком',
  config_bad_file: 'Это не файл настроек CoreGSM или он повреждён',
  rcon_password_required: 'Укажите пароль RCON',
  rcon_not_configured: 'Сначала сохраните порт и пароль RCON',
  game_address_port: 'Укажите игру, адрес и порт',
  display_address_format: 'Адрес для отображения не должен содержать пробелов и кавычек',
  channel_id_format: 'ID канала — число из 15–25 цифр',
  alert_channel_first: 'Сначала выберите канал для оповещений',
  bulk_select: 'Выберите привязки и действие',
  delivery_not_found: 'Доставка не найдена',
  retry_failed_only: 'Повторить можно только неудавшуюся доставку',
  check_filter: 'Проверьте параметры фильтра',

  // ---- reviews, pinned notice, subscription test ----
  review_not_found: 'Отзыв не найден',
  review_own_flag: 'Свой отзыв отмечать нельзя',
  review_reply_long: 'Ответ — до 600 символов',
  notice_long: 'Текст объявления — до 500 символов',
  sub_test_wait: 'Подождите несколько секунд перед следующей проверкой',

  // ---- reports on players ----
  report_bad: 'Выберите причину; описание — до 500 символов',
  report_dup: 'Ваша жалоба на этого игрока уже на рассмотрении',
  report_limit: 'Не больше {n} жалоб в сутки',
  report_verdict_bad: 'Укажите решение; комментарий — до 300 символов',
  report_not_found: 'Жалоба не найдена',
  comments_closed: 'Комментарии к этой новости закрыты',
  comment_bad: 'Комментарий: от 1 до 1000 символов',
  comment_burst: 'Слишком много комментариев подряд. Подождите немного',
  comment_reply_bad: 'Ответить можно только на комментарий к этой же новости',
  comment_dup: 'Такой комментарий уже есть',
  comment_not_found: 'Комментарий не найден',
  comment_not_yours: 'Это не ваш комментарий',
  comment_yours: 'Это ваш комментарий',
  comment_edit_late: 'Править комментарий можно в течение 10 минут',
  comment_pin_bad: 'Закрепить можно только основной комментарий',
  report_closed: 'Жалоба уже рассмотрена',
  wipe_bad: 'Проверьте сценарий: у вайпа есть название и время, в команде не больше 200 символов',
  wipe_past: 'Время вайпа должно быть в будущем',
  wipe_not_found: 'Сценарий не найден',
  wipe_locked: 'Сценарий уже запущен или завершён',

  // ---- following a player ----
  follow_nick_missing: 'Укажите ник игрока',
  follow_limit: 'Можно следить не больше чем за {n} игроками',

  // ---- maintenance windows ----
  maintenance_not_found: 'Окно обслуживания не найдено',
  note_title_required: 'Укажите заголовок',
  note_title_long: 'Заголовок не длиннее 120 символов',
  note_body_long: 'Текст не длиннее 1000 символов',
  note_not_found: 'Заметка не найдена',
  bad_date: 'Неверная дата',
  title_required: 'Укажите название',
  end_after_start: 'Окончание должно быть позже начала',
  window_max_7d: 'Окно обслуживания не может быть длиннее 7 суток',
  daily_max_24h: 'Ежедневное окно не может быть длиннее суток',

  // ---- news ----
  news_not_found: 'Новость не найдена',
  version_not_found: 'Версия не найдена',
  version_unrestorable: 'Эту версию нельзя восстановить: {reason}',
  news_time_draft_only: 'Время можно менять только у черновика или запланированной новости',
  news_sending: 'Новость сейчас отправляется, подождите несколько секунд',
  news_already_sent: 'Эта новость уже опубликована или отправляется',
  image_8mb: 'Загрузите картинку PNG, JPG, GIF или WebP до 8 МБ',
  test_channel_missing: 'Не задан тестовый канал: выберите его в настройках новостей',
  test_not_found: 'Тест не найден',
  bad_reaction: 'Неверная реакция',
  too_many_reactions: 'Слишком много реакций. Подождите минуту.',
  bad_draft: 'Неверные данные черновика',
  draft_too_large: 'Черновик слишком большой',
  bad_channel: 'Неверный канал',
  key_required: 'Укажите key',
  pinned_bool: 'Укажите pinned: true или false',
  publish_in_future: 'Укажите время публикации в будущем',
  publish_time_or_null: 'Укажите время публикации или null',
  news_channel_required: 'Выберите канал для новости',
  title_max: 'Заголовок: не более 256 символов',
  text_max: 'Текст: не более 4096 символов',
  field_name_required: 'У каждого поля должно быть название',
  field_value_required: 'У каждого поля должен быть текст',
  field_value_max: 'Текст поля: не более 1024 символов',
  fields_max: 'Полей не больше 25',
  content_max: 'Сообщение над embed: не более 2000 символов',
  extra_embeds_max: 'Дополнительных embed не больше 9',
  status_embeds_max: 'Статусов серверов не больше 5',
  gallery_max: 'В галерее не больше 6 картинок',
  change_required: 'Текст изменения не может быть пустым',
  change_max: 'Изменение: не более 200 символов',
  changes_max: 'Изменений не больше 20',
  countdown_label_max: 'Подпись таймера: не более 60 символов',
  button_label_required: 'У кнопки должна быть подпись',
  button_label_max: 'Подпись кнопки: не более 40 символов',
  buttons_max: 'Кнопок не больше 3',
  empty_message: 'Напишите текст или заполните embed: пустое сообщение отправить нельзя',
  embeds_max_10: 'В сообщении не больше 10 embed',
  embed_too_long: 'Embed длиннее 6000 символов (лимит Discord): сократите текст',
  embeds_too_long: 'Все embed вместе длиннее 6000 символов (лимит Discord): сократите текст',

  // ---- backups ----
  backup_op_failed: 'Не удалось выполнить операцию: {reason}',
  backup_not_found: 'Копия не найдена',
  backup_nothing_to_check: 'Копий пока нет: проверять нечего',
  check_input: 'Проверьте введённые данные',
  backup_phrase_seen: 'Фраза уже подтверждена',
  api_allow_list: 'Список адресов: до 20 записей, каждая — адрес или сеть вида 203.0.113.0/24',
  reauth_required: 'Это защищённое действие: подтвердите его паролем ещё раз',
  password_short_staff: 'Для администратора и модератора пароль должен быть не короче 12 символов',
  password_common: 'Этот пароль слишком простой: он входит в список самых частых. Придумайте другой',
  password_same_as_name: 'Пароль не должен совпадать с именем аккаунта',
  password_run: 'Пароль не должен быть повторяющимся или простой последовательностью',
  confirm_username: 'Введите имя аккаунта для подтверждения',
  backup_remote_https: 'Адрес для копии должен начинаться с https://',
  backup_s3_https: 'Адрес хранилища должен начинаться с https://',
  backup_s3_endpoint: 'Адрес хранилища: например https://s3.eu-central-1.amazonaws.com',
  backup_s3_bucket: 'Имя бакета: 2–63 символа, буквы, цифры, точка, дефис',
  backup_s3_keys: 'Нужны ключ доступа и секретный ключ',
  backup_s3_none: 'Хранилище S3 не настроено',
  backup_passphrase_min: 'Пароль шифрования: не короче 8 символов',
  backup_settings_range: 'Проверьте поля: расписание off/daily/weekly, хранить от 1 до 30 копий',
  backup_busy: 'Резервная копия уже создаётся, подождите',
  backup_corrupt: 'Файл повреждён',
  backup_not_encrypted: 'Это не зашифрованная копия CoreGSM',
  backup_bad_passphrase: 'Неверный пароль шифрования или файл повреждён',
  backup_not_coregsm: 'Файл повреждён или это копия не от CoreGSM',
  backup_no_admin: 'В копии нет ни одного активного администратора: восстановление отменено, чтобы вы не потеряли доступ к панели',
  backup_bad_entry: 'В архиве есть недопустимый файл («{name}»). Восстановление отменено.',
  backup_needs_passphrase: 'Архив зашифрован: укажите пароль шифрования (тот, что был задан при создании копии)',
  backup_bad_structure: 'Архив повреждён или имеет неверную структуру',
  backup_no_db: 'В архиве нет базы данных (coregsm.db)',
  backup_wrong_file: 'Это не файл резервной копии CoreGSM (нужен .tar.gz или .db)',
  backup_wrong_file_short: 'Это не файл резервной копии CoreGSM',
  backup_too_large: 'Файл больше 300 МБ',
  upload_aborted: 'Загрузка прервана',
  // ---- discord extras ----
  quiet_check: 'Проверьте часы',
  faq_bad: 'Вопрос — от 2 до 100 символов, ответ — от 2 до 1500',
  faq_limit: 'Можно хранить не больше 100 ответов',
  giveaway_bad: 'Проверьте поля: нужен канал, приз, число победителей и срок',
  giveaway_not_found: 'Розыгрыш не найден',
  mod_bad: 'Модерация: проверьте каналы, паузу и числа',
  verify_bad: 'Нужны канал, ID роли и текст правил (от 3 символов)',
  support_url_bad: 'Проверьте канал и ссылку (только https://…)',
} as const satisfies Record<string, string>;

export type ErrorCode = keyof typeof ERRORS;

const exact = new Map<string, ErrorCode>();
const templates: { code: ErrorCode; re: RegExp; names: string[] }[] = [];
for (const [code, text] of Object.entries(ERRORS) as [ErrorCode, string][]) {
  const names = [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  if (!names.length) {
    exact.set(text, code);
    continue;
  }
  const pattern = text
    .split(/\{\w+\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('([\\s\\S]+?)');
  templates.push({ code, re: new RegExp(`^${pattern}$`), names });
}

/** the code (and the values of a template) of an error text; null for a text that is not in the catalogue */
export function codeOf(text: string): { code: ErrorCode; params?: Record<string, string> } | null {
  const c = exact.get(text);
  if (c) return { code: c };
  for (const t of templates) {
    const m = t.re.exec(text);
    if (m) return { code: t.code, params: Object.fromEntries(t.names.map((n, i) => [n, m[i + 1]])) };
  }
  return null;
}

/** adds `code` (and `params`) to every error answer whose text is in the catalogue */
export const errorCodes: RequestHandler = (_req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body?: unknown) => {
    if (res.statusCode >= 400 && body && typeof body === 'object' && !Array.isArray(body)) {
      const b = body as { error?: unknown; code?: unknown };
      if (typeof b.error === 'string' && b.code === undefined) {
        const m = codeOf(b.error);
        if (m) body = { ...b, code: m.code, ...(m.params ? { params: m.params } : {}) };
      }
    }
    return json(body);
  };
  next();
};
