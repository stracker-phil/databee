use super::{CliOutcome, Launch, parse};

pub(super) fn run(args: &[&str]) -> Result<CliOutcome, String> {
    run_with(args, "", &|_| None)
}

pub(super) fn run_with(
    args: &[&str],
    stdin: &str,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<CliOutcome, String> {
    let argv = std::iter::once("databee").chain(args.iter().copied());
    parse(argv, 3306, &mut stdin.as_bytes(), env)
}

pub(super) fn launch(args: &[&str]) -> Launch {
    match run(args).unwrap() {
        CliOutcome::Run {
            launch: Some(l), ..
        } => l,
        other => panic!("expected a launch, got {other:?}"),
    }
}
