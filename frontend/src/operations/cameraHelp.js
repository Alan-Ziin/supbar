export function cameraHelp(error) {
  const kind = error?.kind || error?.name || error?.cause?.name
  if (
    [
      'permission-denied',
      'security',
      'NotAllowedError',
      'SecurityError',
    ].includes(kind)
  ) {
    return {
      title: 'Permita o uso da câmera.',
      detail:
        'A câmera está bloqueada para este site. Abra as permissões do site no navegador, permita a câmera e tente novamente.',
    }
  }
  if (['no-camera', 'NotFoundError', 'DevicesNotFoundError'].includes(kind)) {
    return {
      title: 'Câmera não encontrada.',
      detail:
        'Use um celular ou computador com câmera disponível. Se estiver usando uma câmera externa, confira a conexão e tente novamente.',
    }
  }
  if (['in-use', 'NotReadableError', 'TrackStartError'].includes(kind)) {
    return {
      title: 'A câmera está ocupada.',
      detail:
        'Feche outros aplicativos ou abas que estejam usando a câmera e tente novamente.',
    }
  }
  if (['insecure-context', 'unsupported'].includes(kind)) {
    return {
      title: 'Abra em um navegador compatível.',
      detail:
        'Abra o endereço seguro do SUPBAR (https) no navegador do celular, fora do navegador interno de outros aplicativos.',
    }
  }
  return {
    title: 'Não foi possível iniciar a câmera.',
    detail:
      'Confira se o navegador tem permissão para usar a câmera. Feche outros aplicativos que estejam usando a câmera e tente novamente.',
  }
}
