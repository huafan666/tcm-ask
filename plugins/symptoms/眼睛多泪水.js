module.exports = {
  name: '眼睛多泪水',
  trigger(text) { return ['流眼泪', '眼睛流眼泪', '眼泪多', '老流泪', '眼睛老湿'].some(k => text.includes(k)) },
  ask: '是不是眼睛老是流眼泪、水汪汪的？'
}
