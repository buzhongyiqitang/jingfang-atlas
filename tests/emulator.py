"""CI-only acceptance test on an empty Android emulator. Never use a connected phone."""
from pathlib import Path
import re
import json
import subprocess
import time
from xml.etree import ElementTree as xml

pkg = 'com.buzhongyiqitang.jingfang'
version = '1.2.0'
opening = '基础的方子桂枝汤就是经方在阳旦法中最基础的代表方'
out = Path('build/emulator')
out.mkdir(parents=True, exist_ok=True)

def adb(*args, timeout=30):
    return subprocess.check_output(['adb', '-e', *args], timeout=timeout)

def shell(*args):
    return adb('shell', *args).decode().strip()

def until(check, seconds=45):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        value = check()
        if value:
            return value
        time.sleep(1)
    raise AssertionError('Android state timed out')

def capture(name):
    png = adb('exec-out','screencap','-p')
    (out / (name + '.png')).write_bytes(png)
    width, height = [int.from_bytes(png[i:i+4], 'big') for i in (16,20)]
    # 只对图谱自身检查横屏；系统文件选择器独立决定方向。
    if name not in ('error','save','open'):
        assert width > height, (width, height)
    print('screen', name, width, height)

def tree():
    report=shell('uiautomator','dump','/sdcard/atlas-check.xml')
    if 'dumped' not in report:
        return []
    return list(xml.fromstring(adb('exec-out','cat','/sdcard/atlas-check.xml')).iter('node'))

def locate(label):
    for n in tree():
        if label in [n.get('text'),n.get('content-desc')] or (label=='搜索全库方剂' and n.get('class')=='android.widget.EditText'):
            box = [int(v) for v in re.findall(r'\d+',n.get('bounds'))]
            if len(box)==4 and box[2]>box[0] and box[3]>box[1]:
                return [(box[i]+box[i+2])//2 for i in range(2)]

def tap(label):
    point = until(lambda:locate(label))
    print('tap',label,point,flush=True)
    shell('input','tap',*map(str,point))

def app_search():
    # WebView 的 combobox 节点可能只提供搜索按钮，依按钮左侧的可见输入区定位。
    x,y=until(lambda:locate('搜索'))
    shell('input','tap',str(x-180),str(y))
    until(lambda:any(n.get('focused')=='true' and n.get('class')=='android.widget.EditText' for n in tree())
          or 'mInputShown=true' in shell('dumpsys','input_method') or 'mServedInputConnection=' in shell('dumpsys','input_method'),10)
    shell('input','text','3')
    capture('query')
    tap('搜索')

def explanation_visible():
    # 标签和标题都叫“方解”，检查正文，兼容 WebView 按行拆分文字。
    rows = tree()
    for attr in ('text','content-desc'):
        text = ''.join(n.get(attr,'') for n in rows)
        if opening in re.sub(r'\s+', '', text):
            return True
    return False

def check_catalog(catalog):
    rows = catalog['nodes']
    assert len(rows) == 625
    fields = {'comp':625, 'original':569, 'root':200, 'eye':41, 'force':86,
              'method':126, 'pattern':123, 'analysis':469}
    for field, expected in fields.items():
        count = sum(bool(row[field].strip()) for row in rows)
        assert count == expected, (field,count,expected)
    gui = next(row for row in rows if row['n'] == 3)
    assert gui['name'] == '桂枝汤' and opening in gui['analysis']
    assert gui['analysis'].endswith('则人身不过表里，气血不过阴阳耳！')
    full = next(row for row in rows if row['n'] == 201)
    for field in fields:
        assert full[field].strip(), (201,field)

def project_file():
    name='经典经方库.jfgraph'
    path='/sdcard/Download/'+name
    if name not in shell('ls','-1','/sdcard/Download').splitlines(): return None
    # 通过 adb 的文件传输协议取二进制内容，文件名不经过设备 shell 转义。
    dest=out/'saved.jfgraph'
    adb('pull',path,str(dest))
    raw=dest.read_bytes()
    if not raw.endswith(b'}'): return None
    data=json.loads(raw)
    check_catalog(data['catalog'])
    assert data==json.loads((Path('dist')/name).read_bytes())
    print('saved',path,len(raw))
    return name

adb('wait-for-device',timeout=150)
assert shell('getprop','ro.kernel.qemu')=='1' or shell('getprop','ro.boot.qemu')=='1'
until(lambda:shell('getprop','sys.boot_completed')=='1',220)
shell('wm','dismiss-keyguard')
shell('settings','put','secure','show_ime_with_hard_keyboard','0')
shell('wm','size','1080x2400')
shell('wm','density','420')
print(adb('install','-r',f'dist/jingfang-atlas-{version}.apk',timeout=90).decode())
installed = shell('dumpsys','package',pkg)
assert re.search(r'\bversionCode=10200\b',installed)
assert re.search(r'\bversionName='+re.escape(version)+r'(?:\s|$)',installed)
print(shell('am','start','-W','-n',pkg+'/.MainActivity'))
try:
    until(lambda:locate('展开工具栏'))
    capture('start')
    grip=until(lambda:locate('左右拖动调整方笺宽度，点按收起'))
    shell('input','swipe',str(grip[0]),str(grip[1]),str(grip[0]-200),str(grip[1]),'400')
    until(lambda:locate('左右拖动调整方笺宽度，点按收起')[0]<grip[0]-100)
    capture('wide-sheet')
    tap('展开工具栏')
    until(lambda:locate('松墨画布'))
    app_search()
    until(lambda:locate('方解'))
    tap('方解')
    tap('收起工具栏')
    until(lambda:locate('展开工具栏'))
    until(explanation_visible)
    capture('explanation')
    tap('展开工具栏')
    tap('保存工程')
    until(lambda:'documentsui' in shell('dumpsys','activity','activities').lower())
    until(lambda:locate('SAVE') or locate('Save') or locate('保存'))
    capture('save')
    save = until(lambda:locate('SAVE') or locate('Save') or locate('保存'))
    shell('input','tap',*map(str,save))
    until(lambda:locate('松墨画布'))
    print('Downloads',shell('ls','-la','/sdcard/Download'))
    name=until(project_file,30)
    tap('方库与工程')
    tap('打开工程或导入备份')
    until(lambda:'documentsui' in shell('dumpsys','activity','activities').lower())
    capture('open')
    item=until(lambda:locate(name) or locate(Path(name).stem))
    shell('input','tap',*map(str,item))
    until(lambda:locate('松墨画布'))
    until(lambda:locate('全库总图'))
    capture('reopen')
    print('PASS APK install, landscape, search, explanation, system document save and reopen')
except Exception:
    capture('error')
    rows=tree()
    print('UI',[(n.get('text','')[:32],n.get('content-desc','')[:24]) for n in rows if n.get('text') or n.get('content-desc')][:16])
    print('Focus',[(n.get('class'),n.get('text','')[:30],n.get('bounds')) for n in rows if n.get('focused')=='true' or n.get('class')=='android.widget.EditText'])
    print('Sheet',[(n.get('text','')[:32],n.get('bounds')) for n in rows if n.get('text')][-22:])
    raise
