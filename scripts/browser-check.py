# Optional developer browser checks. Requires Playwright and Chromium, neither needed to run the website.
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
html=(root/'index.html').read_text()
shots=Path(sys.argv[1]) if len(sys.argv)>1 else root/'screenshots';shots.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1600,'height':1000});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(html);page.wait_for_timeout(200)
 def click(a):page.locator(f'[data-do="{a}"]').first.click(timeout=4000)
 def pause():
  if 'Pause' in page.locator('#run').inner_text():click('run')
 def steps(n):
  pause()
  for _ in range(n):click('step')
 def metric(x):return page.locator('#topmetrics').inner_text().replace('\n',' ')
 pause();click('reset');click('heavy');pause();steps(5);page.screenshot(path=str(shots/'overview.png'))
 assert '100%' in metric('CPU NOW');assert page.locator('.queue .token').count()>4
 click('pid:100');assert 'PROCESS CONTROL BLOCK' in page.locator('#inspector').inner_text()
 click('view:cpu');page.locator('#algorithm').select_option('RR');page.locator('#quantum').select_option('2');steps(5);assert page.locator('.track button').count()>0;page.screenshot(path=str(shots/'cpu.png'))
 click('reset');click('start');pause();steps(3);click('pid:100');click('fault');pause();assert 'PAGE FAULT' in page.locator('#main').inner_text();steps(4);assert 'FAULT RESOLVED' in page.locator('#main').inner_text();click('frame:0');assert 'MEMORY LOCATION' in page.locator('#inspector').inner_text();page.screenshot(path=str(shots/'memory.png'))
 click('reset');click('deadlock');pause();assert 'DEADLOCK DETECTED' in page.locator('#main').inner_text();page.screenshot(path=str(shots/'deadlock.png'));click('resolve');pause();assert 'NO CIRCULAR WAIT' in page.locator('#main').inner_text()
 click('reset');click('view:hardware');click('shutdown');assert 'OFF' in metric('POWER');click('boot');pause();steps(6);assert 'ON' in metric('POWER');click('newfile');page.locator('#file').fill('demo.txt');page.locator('#modalform button[type=submit]').click();pause();assert 'demo.txt' in page.locator('.filelist').inner_text();click('readfile:demo.txt');pause();steps(5);assert 'COMPLETED 1' in page.locator('#main').inner_text();page.screenshot(path=str(shots/'hardware.png'));click('deletefile:demo.txt');pause();assert 'No virtual files' in page.locator('.filelist').inner_text()
 click('view:resources');click('race');pause();steps(4);assert 'Lost update' in page.locator('#main').inner_text();click('mutex');pause();steps(4);assert 'Correct result' in page.locator('#main').inner_text()
 click('view:labs');click('lab:pages');assert 'FAULTS / TOTAL' in page.locator('#main').inner_text();click('labnext');page.locator('#refs').fill('1,2,1,3');page.locator('#frames').fill('2');click('labcalc');assert page.locator('.refcol').count()==4;page.screenshot(path=str(shots/'experiments.png'));click('lab:banker');assert 'SAFE STATE' in page.locator('#main').inner_text();click('lab:disk');assert 'TOTAL SEEK DISTANCE' in page.locator('#main').inner_text();click('lab:allocation');assert 'Block 1' in page.locator('#main').inner_text()
 click('view:overview');click('reset');click('start');pause();steps(1);click('back');assert 'Restored previous simulation checkpoint' in page.locator('#statusline').inner_text()
 page.set_viewport_size({'width':390,'height':844});page.screenshot(path=str(shots/'mobile.png'),full_page=True);assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 2')
 assert not errors,errors
 print('PASS: Chromium interaction smoke test (overview, CPU, page fault, frame inspection, deadlock/recovery, boot, file/I/O, synchronization, four experiments, rollback, mobile width). No uncaught errors.')
 b.close()
