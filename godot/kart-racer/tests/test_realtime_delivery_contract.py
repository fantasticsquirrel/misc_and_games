import configparser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_working_realtime_identity_is_explicit_and_isolated():
    parser = configparser.ConfigParser(interpolation=None)
    parser.read(ROOT / 'export_presets.cfg')
    expected = '"Android Realtime Trial"'
    names = [s for s in parser.sections() if parser[s].get('name') == expected]
    assert len(names) == 1, 'the user-tested realtime identity needs its own preset'
    section = names[0]
    options = parser[section + '.options']
    assert options['package/unique_name'] == '"com.fantasticsquirrel.miscandgames.godotkartrace.qa.realtime"'
    assert options['package/name'] == '"Kart Racer Realtime"'
    assert options['version/code'] == '6'
    assert options['version/name'] == '"0.4.0-qa.3-realtime"'
    assert options['architectures/arm64-v8a'] == 'true'
    for key in ('architectures/armeabi-v7a', 'architectures/x86_64',
                'user_data_backup/allow', 'permissions/internet'):
        assert options[key] == 'false'
    for key, value in options.items():
        if key.startswith('keystore/'):
            assert value == '""', 'signing material stays outside source'
    ids = [parser[s]['package/unique_name'] for s in parser.sections() if s.endswith('.options')]
    assert len(ids) == len(set(ids))
    assert not any('.usertrial' in identity for identity in ids), 'retire failed vc5 export, not old installed saves'
    for pattern in ('tests/*', 'qa/*'):
        assert pattern in parser[section]['exclude_filter']


def test_realtime_verifier_is_isolated_from_historical_approvals():
    import importlib.util
    path = ROOT / 'qa/verify_realtime_apk.py'
    assert path.exists(), 'cleaned resource inventory needs its own verifier'
    spec = importlib.util.spec_from_file_location('realtime_gate_wrapper', path)
    assert spec is not None and spec.loader is not None
    wrapper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(wrapper)
    from qa import verify_v5_qa_apk as historical
    gate = wrapper.verifier()
    assert historical.PACKAGE.endswith('.qa.v5') and historical.CODE == '4'
    assert gate.PACKAGE.endswith('.qa.realtime') and gate.CODE == '6'
    assert gate.ARTIFACT_FAMILY == 'kart-racer-realtime-qa-apk'
    actual = {str(path.relative_to(ROOT).with_suffix(''))
              for path in list(ROOT.glob('*.gd')) + list((ROOT / 'scripts').glob('*.gd'))}
    assert gate.SCRIPT_PATHS == actual
    assert len(actual) == 16
    assert gate.SCRIPTS == {'assets/' + name + '.gdc' for name in actual}
    assert all(gate.SCRIPT_REMAPS['assets/' + name + '.gd.remap'] == 'res://' + name + '.gdc' for name in actual)
    assert gate.APPROVAL_PUBLIC_KEY == historical.APPROVAL_PUBLIC_KEY
    assert gate.TRIAL_SCOPE == historical.TRIAL_SCOPE
    assert callable(gate.validate_resources) and callable(gate.load_approval)
