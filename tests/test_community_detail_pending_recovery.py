import json
import os
import re
import unittest
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'scripts_go/web_r_go_20260629_1025'
SCRIPT = Path(os.environ.get('COMMUNITY_DETAIL_TEST_SCRIPT', ASSETS / 'scripts_v2/community/set_main_solid_edit_comment_mini_20260927_pending_publication.js'))
ID = '11111111-1111-4111-8111-111111111111'
OTHER = '22222222-2222-4222-8222-222222222222'
READ = '/blank/ajax_board/get_read_article/'
COMMENTS = '/blank/ajax_board/get_read_article_comment/'
ARTICLE = {'uuid': ID, 'title': 'Current verified article', 'content': 'Current verified body',
           'category_url': 'free', 'check_reader': 'user', 'is_secret': 0,
           'user_nickname': 'Public fixture author', 'user_role': 'fixture',
           'created_at': '2026-10-08 23:58:15', 'cnt_read': 1, 'cnt_comment': 0, 'attachments': []}
PENDING = {'ok': False, 'pending': True, 'uuid': '', 'title': '', 'content': '',
           'category_url': '', 'check_reader': 'user', 'is_secret': 0}


class CommunityDetailRecoveryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    @staticmethod
    def fulfill(route, body, status=200):
        route.fulfill(status=status, content_type='application/json', body=json.dumps(body))

    def render(self, responder, *, reduced_motion=False, ignore_abort=False, hold_comments=False, width=1440):
        page = self.browser.new_page(viewport={'width': width, 'height': 900}, reduced_motion='reduce' if reduced_motion else 'no-preference')
        self.addCleanup(page.close)
        page.set_default_timeout(2000)
        page.add_init_script('Object.assign(window,' + json.dumps({'url': 'free', 'sub': '', 'mode': 'read',
            'orderID': ID, 'gv_username': '', 'gv_role': 'guest', 'init_url': '/community/'}) + ');')
        page.add_init_script('''window.WebRI18n={language:'ko'};
          window.getCookie=(key)=>key==='csrftoken'?'fixture-csrf':'';
          window.WebRSolidEdit={renderContent:(target,content)=>{target.textContent=content;}};
          window.primaryActive=0;window.primaryMax=0;window.primaryCompleted=0;window.primaryAborts=0;
          const nativeFetch=window.fetch.bind(window);
          window.fetch=(url,init={})=>{
            if(new URL(url,location.href).pathname!=='/blank/ajax_board/get_read_article/')return nativeFetch(url,init);
            primaryMax=Math.max(primaryMax,++primaryActive);
            init.signal?.addEventListener('abort',()=>primaryAborts++,{once:true});
            return nativeFetch(url,init).finally(()=>{primaryActive--;primaryCompleted++;});
          };''')
        if ignore_abort:
            page.add_init_script('''const trackedFetch=window.fetch;
              window.fetch=(url,init={})=>new URL(url,location.href).pathname==='/blank/ajax_board/get_read_article/'?
                new Promise(resolve=>{window.ignoredCalls=(window.ignoredCalls||0)+1;window.resolveIgnored=resolve;}):trackedFetch(url,init);''')
        calls, held, errors, unexpected = [], [], [], []
        page.on('pageerror', lambda error: errors.append(str(error)))

        def route(r):
            path = urlsplit(r.request.url).path
            if path == '/community/free/read/' + ID + '/':
                r.fulfill(status=200, content_type='text/html', body='<html lang="ko"><div id="div_main"></div></html>')
            elif path == READ:
                calls.append({'path': path, 'body': r.request.post_data, 'form': re.findall(r'name="([^"]+)"\r\n\r\n([^\r]*)', r.request.post_data or ''), 'headers': r.request.headers})
                responder(r, sum(c['path'] == READ for c in calls), held)
            elif path == COMMENTS:
                calls.append({'path': path, 'body': r.request.post_data})
                if hold_comments:
                    held.append(r)
                else:
                    self.fulfill(r, {})
            elif urlsplit(r.request.url).netloc == 'cdn.jsdelivr.net' and path.startswith('/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/') and path.endswith('.svg'):
                r.fulfill(status=200, content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg"/>')
            else:
                unexpected.append(path)
                r.abort()

        def cleanup():
            for r in held:
                try:
                    r.abort()
                except Exception:
                    pass
            page.unroute_all(behavior='ignoreErrors')
        self.addCleanup(cleanup)
        page.route('**/*', route)
        page.goto('https://detail.test/community/free/read/' + ID + '/')
        page.clock.install()
        page.add_style_tag(path=str(ASSETS / 'styles_v2/common/public_tailwind_20260905.min.css'))
        page.add_script_tag(path=str(ASSETS / 'vendor/common/react_stack_jquery_react_htmx_alpine_20260510.js'))
        page.evaluate("() => {window.Div_page_header=props=>React.createElement('h2',null,props.title);}")
        page.add_script_tag(path=str(SCRIPT))
        page.evaluate('window.__done=false;void set_main_read().then(()=>window.__done=true)')
        return page, calls, held, errors, unexpected

    def test_arabic_digest_keeps_ltr_functions_and_dates(self):
        article = dict(ARTICLE, source='rcommunity', category_url='rcommunity',
                       display_title_language='ar', display_content_language='ar',
                       title='مشكلة في ee_install()', content='جرّب ee_install() في 2026‑12‑24')
        page, _, _, errors, _ = self.render(lambda route, n, held: self.fulfill(route, article), width=390)
        page.add_style_tag(path=str(ROOT / 'styles/community_digest_read_20260511.css'))
        body = page.locator('#div_community_read_content')
        body.locator('bdi').first.wait_for()
        self.assertEqual(body.text_content(), article['content'])
        self.assertEqual(body.locator('bdi[dir=ltr]').all_text_contents(), ['ee_install()', '2026‑12‑24'])
        self.assertEqual(page.locator('#div_community_read_header bdi').text_content(), 'ee_install()')
        self.assertEqual(body.evaluate('(el) => getComputedStyle(el).direction'), 'rtl')
        page.add_style_tag(content='.webr-solid-content-viewer h2 { border-left: 4px solid blue; padding-left: .85rem; }')
        widths = body.evaluate('''el => {
            el.classList.add('webr-solid-content-viewer');
            const heading = document.createElement('h2');
            heading.textContent = 'عنوان';
            el.append(heading);
            const rule = getComputedStyle(heading);
            return [rule.borderLeftWidth, rule.borderRightWidth, rule.paddingLeft];
        }''')
        self.assertEqual(widths, ['0px', '4px', '0px'])
        self.assertTrue(page.evaluate("""() => {
            const root = document.createElement('div');
            root.innerHTML = '<strong>pkg::plot()</strong><code>plot()</code><a href="/x">plot()</a>';
            isolateDigestTechnicalRuns(root);
            return root.querySelectorAll('bdi').length === 1 &&
                root.querySelector('strong bdi').textContent === 'pkg::plot()' &&
                digestReadTitle({category_url:'rcommunity',display_title_language:'ko'},'plot()') === 'plot()';
        }"""))
        self.assertFalse(errors)

    def test_detail_heading_follows_accepted_category_and_locale(self):
        article = dict(ARTICLE, source="rcommunity", category_url="rcommunity")
        page, calls, _, errors, _ = self.render(lambda route, n, held: self.fulfill(route, article), width=390)
        heading = page.locator("#div_community_read_section")
        heading.get_by_text("R Community", exact=True).wait_for()
        page.evaluate("""() => {
            window.readHeadingNode = document.querySelector('#div_community_read_section');
            window.Div_page_header = props => React.createElement('h2', null, props.title + ' / ' + props.subtitle);
            window.WebRI18n.language = 'es';
            window.WebRI18n.t = label => label === '커뮤니티' ? 'Comunidad' : label;
            window.dispatchEvent(new CustomEvent('webr:language-change', {detail: {language: 'es'}}));
        }""")
        page.wait_for_function("window.primaryCompleted >= 2")
        heading.get_by_text("R Community / Comunidad", exact=True).wait_for()
        self.assertTrue(page.evaluate("window.readHeadingNode === document.querySelector('#div_community_read_section')"))
        self.assertEqual(sum(c["path"] == READ for c in calls), 2)
        self.assertFalse(errors)

    def resolve_header(self, page, role):
        page.evaluate('''role => {
          document.body.insertAdjacentHTML('afterbegin','<div id="div_menu_sub_header"></div>');
          const original = window.fetch;
          window.fetch=(url,init)=>url==='/ajax_get_menu_header/'?
            Promise.resolve(new Response(JSON.stringify({role,name:'Controlled viewer'}))):original(url,init);
        }''', role)
        page.add_script_tag(path=str(ASSETS / 'scripts_v2/common/header/header_product_20260927_1610.js'))
        page.evaluate('void get_menu_header()')
        page.wait_for_function('role=>window.gv_role===role', arg=role)

    def test_related_packages_are_distinct_from_primary_sources(self):
        original = 'https://stackoverflow.com/questions/80024445/ee-install-cant-find-python-environment'
        article = dict(ARTICLE, source='rcommunity', category_url='rcommunity',
                       original_links=[dict(url=original, status='unavailable')],
                       related_packages=[dict(name=x) for x in ['rgee', 'rgee', 'reticulate', '../deny']])
        page, _, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, article), width=360)
        page.add_style_tag(path=str(ROOT / 'styles/community_digest_read_20260511.css'))
        box = page.locator('#div_community_read_originals')
        box.locator('.webr-ref-related').wait_for()
        self.assertEqual(box.locator('.webr-ref-link').get_attribute('href'), original)
        self.assertEqual(box.locator('.webr-ref-note').count(), 1)
        self.assertEqual(box.locator('.webr-ref-related a').all_text_contents(), ['rgee', 'reticulate'])
        self.assertEqual(box.locator('.webr-ref-related a').first.get_attribute('href'), '/r-ecosystem/packages/rgee/')
        self.assertTrue(box.evaluate('(el)=>el.scrollWidth<=el.clientWidth'))
        self.assertFalse(errors or unexpected, (errors, unexpected))

    def test_originals_follow_the_read_and_clear_on_denial(self):
        links = ['https://stackoverflow.com/questions/123/example', 'https://forum.posit.co/t/topic/2']
        for count in (1, 2):
            article = dict(ARTICLE, source='rcommunity', category_url='rcommunity',
                           original_links=[dict(url=u, title='Official title') for u in links[:count] + [links[0], 'javascript:alert(1)',
                                                         'https://a@example.com/', 'https://a.b/?token=x']])
            page, _, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, article), width=390)
            page.add_style_tag(path=str(ROOT / 'styles/community_digest_read_20260511.css'))
            box = page.locator('#div_community_read_originals')
            box.locator('a').first.wait_for(state='attached')
            self.assertEqual(box.locator('a').count(), count)
            if count == 2:
                self.assertFalse(box.locator('a').first.is_visible())
                box.locator('summary').press('Enter')
            self.assertTrue(box.locator('a').first.is_visible())
            self.assertIn('Official title', box.inner_text())
            self.assertTrue(box.evaluate('(el)=>el.scrollWidth<=el.clientWidth'))
            self.assertEqual(box.locator('a').first.get_attribute('href'), links[0])
            self.assertEqual(box.locator('a').first.get_attribute('rel'), 'noopener noreferrer')
            self.assertEqual(page.locator('#div_community_read_content').inner_text(), ARTICLE['content'])
            page.evaluate("clearCommunityDetailBody()")
            self.assertEqual(box.locator('a').count(), 0)
            self.assertFalse(errors or unexpected, (errors, unexpected))

    def test_actual_late_header_role_discards_old_body_and_paints_fresh_before_comments(self):
        for role in ('관리자', '정회원', ''):
            for width in (1440, 390):
                with self.subTest(role=role, width=width):
                    page, calls, held, errors, unexpected = self.render(
                        lambda r, n, h: h.append(r) if n == 1 else self.fulfill(r, ARTICLE),
                        hold_comments=True, width=width)
                    page.wait_for_function('primaryActive===1')
                    deadline = page.evaluate('communityDetailRead.deadline')
                    self.resolve_header(page, role)
                    page.clock.run_for(100)
                    old = {**ARTICLE, 'title': 'Discarded prior role', 'content': 'Discarded prior body'}
                    self.fulfill(held[0], old)
                    page.get_by_text(ARTICLE['title'], exact=True).wait_for()
                    page.wait_for_function('window.__done===true')
                    self.assertEqual(page.locator('#div_community_read_content').inner_text(), ARTICLE['content'])
                    self.assertNotIn('Discarded prior', page.locator('#div_main').inner_text())
                    self.assertEqual(page.evaluate('communityDetailRead.deadline'), deadline)
                    self.assertEqual(page.evaluate('gv_username'), '')
                    self.assertEqual(self.count(calls), 2)
                    self.assertEqual(self.count(calls, COMMENTS), 1)
                    self.assertEqual(page.evaluate('primaryMax'), 1)
                    self.assertEqual((errors, unexpected), ([], []))

    def test_role_handoff_keeps_terminal_denials_and_original_deadline(self):
        for status in (401, 403, 404, 410):
            with self.subTest(status=status):
                page, calls, held, errors, unexpected = self.render(lambda r, n, h: h.append(r))
                page.wait_for_function('primaryActive===1')
                self.resolve_header(page, '관리자')
                self.fulfill(held[0], {}, status)
                self.assert_error(page, terminal=True)
                self.assertEqual(self.count(calls), 1)
                self.assertEqual(self.count(calls, COMMENTS), 0)
                self.assertEqual((errors, unexpected), ([], []))
        page, calls, held, errors, unexpected = self.render(lambda r, n, h: h.append(r))
        page.wait_for_function('primaryActive===1')
        page.clock.run_for(44000)
        self.resolve_header(page, '정회원')
        self.fulfill(held[0], ARTICLE)
        page.wait_for_function('primaryCompleted===1 && primaryActive===1')
        page.clock.run_for(1000)
        self.assert_error(page)
        page.wait_for_function('window.__done===true')
        self.assertEqual(self.count(calls), 2)
        self.assertEqual(self.count(calls, COMMENTS), 0)
        self.assertEqual((errors, unexpected), ([], []))

    def test_actual_late_header_after_fast_body_hands_off_comments_only(self):
        for role in ('관리자','정회원',''):
            for width in (1440,390):
                with self.subTest(role=role,width=width):
                    page,calls,held,errors,unexpected=self.render(lambda r,n,h:self.fulfill(r,ARTICLE),hold_comments=True,width=width)
                    page.get_by_text(ARTICLE['title'],exact=True).wait_for()
                    page.wait_for_function('window.__done===true && communityCommentRead!==null')
                    deadline=page.evaluate('communityCommentRead.deadline')
                    self.resolve_header(page,role)
                    page.clock.run_for(100)
                    page.wait_for_function('communityCommentRead!==null && communityCommentRead.role===gv_role')
                    page.wait_for_timeout(20)
                    self.assertEqual(self.count(calls,COMMENTS),2)
                    row={'uuid':'33333333-3333-4333-8333-333333333333','uuid_article':ID,'uuid_upper':'',
                         'user_uuid':'fixture-user','user_nickname':'Fixture writer','user_role':'user',
                         'created_at':'2026-10-10 00:00:00','content':'Fresh current comment','active':1,'visible':1,
                         'is_secret':0,'check_comment_reader':'user'}
                    self.fulfill(held[0],{'0':{**row,'content':'Discarded prior comment'}})
                    self.fulfill(held[1],{'0':row})
                    page.get_by_text('Fresh current comment',exact=True).wait_for()
                    self.assertEqual(page.locator('#div_community_read_content').inner_text(),ARTICLE['content'])
                    self.assertNotIn('Discarded prior',page.locator('#div_main').inner_text())
                    self.assertNotIn('현재 계정으로 처리할 수 없습니다',page.locator('#div_main').inner_text())
                    self.assertEqual(page.evaluate('communityCommentRead===null || communityCommentRead.deadline==='+str(deadline)),True)
                    self.assertEqual(self.count(calls),1)
                    self.assertEqual((errors,unexpected),([],[]))

    def test_comment_handoff_denial_account_change_and_original_deadline(self):
        for status in (401,403):
            page,calls,held,errors,unexpected=self.render(lambda r,n,h:self.fulfill(r,ARTICLE),hold_comments=True)
            page.get_by_text(ARTICLE['title'],exact=True).wait_for()
            self.resolve_header(page,'관리자')
            self.fulfill(held[0],{},status)
            page.get_by_role('alert').filter(has_text='현재 계정').wait_for()
            self.assertNotIn(ARTICLE['content'],page.locator('#div_main').inner_text())
            self.assertEqual(self.count(calls,COMMENTS),1)
            self.assertEqual((errors,unexpected),([],[]))
        page,calls,held,errors,unexpected=self.render(lambda r,n,h:self.fulfill(r,ARTICLE),hold_comments=True)
        page.get_by_text(ARTICLE['title'],exact=True).wait_for()
        page.evaluate('gv_username="other-account"')
        page.clock.run_for(100)
        page.get_by_role('alert').filter(has_text='현재 계정').wait_for()
        self.fulfill(held[0],{'0':{'uuid':'old','content':'Old private comment'}})
        self.assertNotIn('Old private comment',page.locator('#div_main').inner_text())
        self.assertEqual(self.count(calls,COMMENTS),1)
        page,calls,held,errors,unexpected=self.render(lambda r,n,h:self.fulfill(r,ARTICLE),hold_comments=True)
        page.get_by_text(ARTICLE['title'],exact=True).wait_for()
        page.clock.run_for(44000)
        self.resolve_header(page,'정회원')
        page.clock.run_for(100)
        page.wait_for_function('communityCommentRead!==null && communityCommentRead.role===gv_role')
        page.clock.run_for(900)
        page.locator('[data-webr-community-action-status="comment-read"]').wait_for()
        self.assertEqual(page.locator('#div_community_read_content').inner_text(),ARTICLE['content'])
        self.assertEqual(self.count(calls,COMMENTS),2)
        self.assertEqual(self.count(calls),1)
        self.assertEqual((errors,unexpected),([],[]))

    def test_pagehide_retires_unabortable_comment_before_same_id_bfcache_restore(self):
        page,calls,held,errors,unexpected=self.render(lambda r,n,h:h.append(r))
        page.wait_for_function('primaryActive===1')
        page.evaluate('''() => {
          const original=fetch;window.__commentCalls=0;
          window.fetch=(url,init)=>url==='/blank/ajax_board/get_read_article_comment/'?
            (++window.__commentCalls===1?new Promise(resolve=>window.__oldComments=resolve):Promise.resolve(new Response('{}'))):original(url,init);
        }''')
        self.fulfill(held[0],ARTICLE)
        page.get_by_text(ARTICLE['title'],exact=True).wait_for()
        page.wait_for_function('typeof window.__oldComments==="function"')
        page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'));dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))")
        page.wait_for_function('primaryActive===1')
        self.fulfill(held[1],ARTICLE)
        page.get_by_text(ARTICLE['title'],exact=True).wait_for()
        page.wait_for_function('window.__commentCalls===2')
        page.evaluate("window.__oldComments(new Response(JSON.stringify({0:{uuid:'old',content:'Retired private comment'}})))")
        page.wait_for_timeout(20)
        self.assertNotIn('Retired private comment',page.locator('#div_main').inner_text())
        self.assertEqual(page.locator('#div_community_read_content').inner_text(),ARTICLE['content'])
        self.assertEqual(self.count(calls),2)
        self.assertEqual((errors,unexpected),([],[]))

    @staticmethod
    def count(calls, path=READ):
        return sum(c['path'] == path for c in calls)

    def assert_no_fake_article(self, page):
        self.assertTrue(page.evaluate('communityState.articleData===null'))
        self.assertNotIn('제목 없음', page.locator('#div_main').inner_text())
        self.assertEqual(page.locator('#div_article_read_buttons button').count(), 0)

    def assert_error(self, page, terminal=False):
        page.locator('#div_community_read_header').get_by_role('alert').wait_for()
        self.assert_no_fake_article(page)
        self.assertEqual(page.locator('#div_community_read_content .animate-pulse').count(), 0)
        self.assertEqual(page.locator('#div_community_read_header').get_attribute('aria-busy'), 'false')
        self.assertEqual(page.locator('#div_community_read_header button').count(), 0)

    def test_real_twenty_second_pending_then_valid_body_never_renders_control_envelope(self):
        page, calls, held, errors, unexpected = self.render(lambda r, n, h: h.append(r) if n == 1 else self.fulfill(r, ARTICLE))
        page.wait_for_function('primaryActive===1')
        page.clock.run_for(20364)
        self.fulfill(held[0], PENDING)
        page.wait_for_function('primaryCompleted===1')
        self.assert_no_fake_article(page)
        self.assertEqual(self.count(calls, COMMENTS), 0)
        page.clock.run_for(180)
        page.get_by_text(ARTICLE['title'], exact=True).wait_for()
        page.wait_for_function('window.__done===true')
        self.assertEqual(page.locator('#div_community_read_content').inner_text(), ARTICLE['content'])
        self.assertIn(ARTICLE['created_at'], page.locator('#div_community_read_header').inner_text())
        self.assertEqual(self.count(calls), 2)
        self.assertEqual(self.count(calls, COMMENTS), 1)
        self.assertEqual(page.evaluate('primaryMax'), 1)
        self.assertEqual([c['form'] for c in calls if c['path'] == READ][0], [c['form'] for c in calls if c['path'] == READ][1])
        self.assertTrue(all(c['headers']['x-csrftoken'] == 'fixture-csrf' for c in calls if c['path'] == READ))
        self.assertEqual((errors, unexpected), ([], []))

    def test_three_pending_attempts_stop_without_retry_action_and_new_request_reads_current_body(self):
        page, calls, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, PENDING if n <= 3 else ARTICLE))
        page.wait_for_function('primaryCompleted===1')
        page.clock.run_for(180)
        page.wait_for_function('primaryCompleted===2')
        page.clock.run_for(360)
        self.assert_error(page)
        page.clock.run_for(45000)
        self.assertEqual(self.count(calls), 3)
        self.assertEqual(self.count(calls, COMMENTS), 0)
        self.assertEqual(page.locator('#div_community_read_header button').count(), 0)
        page.evaluate('void get_read_article("init")')
        page.get_by_text(ARTICLE['title'], exact=True).wait_for()
        self.assertEqual(self.count(calls), 4)
        self.assertEqual((errors, unexpected), ([], []))

    def test_deadline_aborts_slow_second_read_and_does_not_extend_total(self):
        page, calls, held, errors, unexpected = self.render(lambda r, n, h: h.append(r))
        page.wait_for_function('primaryActive===1')
        page.clock.run_for(20364)
        self.fulfill(held[0], PENDING)
        page.wait_for_function('primaryCompleted===1')
        page.clock.run_for(180)
        page.wait_for_function('primaryActive===1')
        page.clock.run_for(24456)
        self.assert_error(page)
        page.wait_for_function('window.__done===true')
        self.assertEqual(self.count(calls), 2)
        self.assertGreaterEqual(page.evaluate('primaryAborts'), 1)
        page.clock.run_for(45000)
        self.assertEqual(self.count(calls), 2)
        self.assertEqual((errors, unexpected), ([], []))

    def test_terminal_denials_clear_previous_body_without_retry_or_comments(self):
        scenarios = [({}, status) for status in (401, 403, 404, 410)] + [({**PENDING, flag: True}, 200) for flag in ('not_found', 'access_denied', 'denied', 'withdrawn')]
        for body, status in scenarios:
            with self.subTest(status=status, flags=list(body)):
                page, calls, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, body, status))
                self.assert_error(page, terminal=True)
                page.clock.run_for(45000)
                self.assertEqual(self.count(calls), 1)
                self.assertEqual(self.count(calls, COMMENTS), 0)
                self.assertEqual((errors, unexpected), ([], []))
        page, calls, _, _, _ = self.render(lambda r, n, h: self.fulfill(r, ARTICLE if n == 1 else {'ok': False, 'not_found': True}))
        page.get_by_text(ARTICLE['title'], exact=True).wait_for()
        page.wait_for_function('window.__done===true')
        page.evaluate('void get_read_article("locale")')
        self.assert_error(page, terminal=True)
        self.assertNotIn(ARTICLE['content'], page.locator('#div_main').inner_text())

    def test_unknown_or_mismatched_payload_never_auto_retries_or_paints(self):
        for data in [{'pending': True}, {**PENDING, 'error': 'fixed test error'}, {**ARTICLE, 'uuid': OTHER},
                     {**ARTICLE, 'check_reader': 'unknown'}, {**ARTICLE, 'content': None}, {**ARTICLE, 'partial': True},
                     {**ARTICLE, 'complete': False}, {**ARTICLE, 'ok': False}]:
            with self.subTest(keys=list(data)):
                page, calls, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, data))
                self.assert_error(page)
                page.clock.run_for(45000)
                self.assertEqual(self.count(calls), 1)
                self.assertEqual(self.count(calls, COMMENTS), 0)
                self.assertEqual((errors, unexpected), ([], []))

    def test_empty_title_body_and_fresh_server_masked_secret_keep_original_contract(self):
        for data in [{**ARTICLE, 'title': '', 'content': ''}, {**ARTICLE, 'is_secret': 1, 'content': '<p>비밀 글입니다.</p>'},
                     {**ARTICLE, 'is_secret': 1, 'check_reader': 'writer'}]:
            with self.subTest(secret=data['is_secret'], reader=data['check_reader']):
                page, calls, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, data))
                page.wait_for_function('window.__done===true')
                self.assertEqual(page.evaluate('communityState.articleData.check_reader'), data['check_reader'])
                self.assertEqual(page.locator('#div_community_read_content').inner_text(), data['content'])
                self.assertEqual(page.locator('#div_community_read_header [role=alert]').count(), 0)
                self.assertEqual(self.count(calls), 1)
                self.assertEqual((errors, unexpected), ([], []))

    def test_changed_uuid_locale_viewer_or_route_cancels_old_owner_before_paint(self):
        for change in [f'orderID={json.dumps(OTHER)}', 'communityLocaleEpoch++;WebRI18n.language="en"',
                       'gv_username="different viewer"', 'history.pushState({},"","/community/free/")']:
            with self.subTest(change=change):
                page, calls, held, errors, unexpected = self.render(lambda r, n, h: h.append(r))
                page.wait_for_function('primaryActive===1')
                page.evaluate(change)
                page.clock.run_for(100)
                page.wait_for_function('window.__done===true')
                self.assert_no_fake_article(page)
                self.assertEqual(page.locator('#div_community_read_header [role=alert]').count(), 0)
                self.assertGreaterEqual(page.evaluate('primaryAborts'), 1)
                self.assertEqual(self.count(calls), 1)
                self.assertEqual((errors, unexpected), ([], []))

    def test_ignored_abort_late_response_and_stale_comments_cannot_paint_new_owner(self):
        page, _, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, ARTICLE), ignore_abort=True)
        page.wait_for_function('typeof window.resolveIgnored==="function"')
        page.evaluate(f'orderID={json.dumps(OTHER)}')
        page.clock.run_for(100)
        page.wait_for_function('window.__done===true')
        page.evaluate('resolveIgnored(new Response(' + json.dumps(json.dumps(ARTICLE)) + ',{status:200}))')
        page.wait_for_timeout(40)
        self.assert_no_fake_article(page)
        self.assertEqual((errors, unexpected), ([], []))
        page, calls, held, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, ARTICLE), hold_comments=True)
        page.get_by_text(ARTICLE['title'], exact=True).wait_for()
        page.wait_for_function('window.__done===true')
        self.assertEqual(self.count(calls, COMMENTS), 1)
        page.evaluate(f'orderID={json.dumps(OTHER)};communityState.articleData=null')
        self.fulfill(held[0], {'0': {'uuid': 'old-comment', 'content': 'Old private comment'}})
        page.wait_for_timeout(40)
        self.assertTrue(page.evaluate('communityState.commentData===null'))
        self.assertNotIn('Old private comment', page.locator('#div_main').inner_text())
        self.assertEqual((errors, unexpected), ([], []))

    def test_deadline_rejects_unabortable_late_fetch_and_json_completion(self):
        for after_json in (False, True):
            with self.subTest(after_json=after_json):
                page, calls, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, ARTICLE), ignore_abort=True)
                page.wait_for_function('typeof window.resolveIgnored==="function"')
                if after_json:
                    page.evaluate("resolveIgnored({ok:true,status:200,json:()=>new Promise(resolve=>window.resolveLateJSON=resolve)})")
                    page.wait_for_function('typeof window.resolveLateJSON==="function"')
                page.clock.run_for(45000)
                self.assert_error(page)
                page.wait_for_function('window.__done===true')
                if after_json:
                    page.evaluate('resolveLateJSON(' + json.dumps(ARTICLE) + ')')
                else:
                    page.evaluate('resolveIgnored(new Response(' + json.dumps(json.dumps(ARTICLE)) + ',{status:200}))')
                page.wait_for_timeout(40)
                self.assert_error(page)
                self.assertEqual(self.count(calls, COMMENTS), 0)
                self.assertEqual((errors, unexpected), ([], []))

    def test_bfcache_restore_starts_exactly_one_fresh_owner_and_ignores_old_response(self):
        page, calls, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, ARTICLE), ignore_abort=True)
        page.wait_for_function('window.ignoredCalls===1')
        page.evaluate('window.oldResolver=window.resolveIgnored;window.dispatchEvent(new Event("pagehide"))')
        page.wait_for_function('window.__done===true')
        self.assert_no_fake_article(page)
        page.evaluate('window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}))')
        page.wait_for_function('window.ignoredCalls===2')
        page.evaluate('resolveIgnored(new Response(' + json.dumps(json.dumps(ARTICLE)) + ',{status:200}))')
        page.get_by_text(ARTICLE['title'], exact=True).wait_for()
        page.wait_for_function('communityDetailRead.running===false')
        old = {**ARTICLE, 'title': 'Obsolete article title', 'content': 'Obsolete article body'}
        page.evaluate('oldResolver(new Response(' + json.dumps(json.dumps(old)) + ',{status:200}))')
        page.wait_for_timeout(40)
        self.assertEqual(page.evaluate('window.ignoredCalls'), 2)
        self.assertEqual(page.locator('#div_community_read_content').inner_text(), ARTICLE['content'])
        self.assertNotIn(old['title'], page.locator('#div_main').inner_text())
        self.assertEqual(self.count(calls, COMMENTS), 1)
        self.assertEqual((errors, unexpected), ([], []))
        for change in ['mode="edit"', 'orderID=' + json.dumps(OTHER), 'history.replaceState({},"","/community/free/")']:
            with self.subTest(ineligible=change):
                page, _, _, errors, unexpected = self.render(lambda r, n, h: self.fulfill(r, ARTICLE), ignore_abort=True)
                page.wait_for_function('window.ignoredCalls===1')
                page.evaluate('window.dispatchEvent(new Event("pagehide"));' + change)
                page.wait_for_function('window.__done===true')
                page.evaluate('window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}))')
                page.wait_for_timeout(40)
                self.assertEqual(page.evaluate('window.ignoredCalls'), 1)
                self.assert_no_fake_article(page)
                self.assertEqual((errors, unexpected), ([], []))

    def test_pagehide_reduced_motion_and_duplicate_call_share_bounded_owner(self):
        page, calls, _, errors, unexpected = self.render(lambda r, n, h: h.append(r), reduced_motion=True)
        page.wait_for_function('primaryActive===1')
        self.assertEqual(page.locator('#div_community_read_content .animate-pulse').count(), 0)
        page.evaluate('void get_read_article("init");window.dispatchEvent(new Event("pagehide"))')
        page.wait_for_function('window.__done===true')
        page.clock.run_for(45000)
        self.assert_no_fake_article(page)
        self.assertEqual(self.count(calls), 1)
        self.assertGreaterEqual(page.evaluate('primaryAborts'), 1)
        self.assertEqual((errors, unexpected), ([], []))


if __name__ == '__main__':
    unittest.main()
